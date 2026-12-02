import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = (Deno.env.get("CORS_ALLOW_ORIGIN") ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

function responseHeaders(origin: string) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Max-Age": "86400",
    "Content-Type": "application/json",
    "Vary": "Origin",
  };
}

function jsonResponse(status: number, body: Record<string, unknown>, origin: string) {
  return new Response(JSON.stringify(body), { status, headers: responseHeaders(origin) });
}

function isUuid(value: unknown): value is string {
  return typeof value === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

async function readJsonBody(request: Request) {
  const maxBytes = 4096;
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > maxBytes) return { error: "too_large" as const };

  const reader = request.body?.getReader();
  if (!reader) return { error: "invalid" as const };
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      return { error: "too_large" as const };
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return { body: JSON.parse(new TextDecoder().decode(bytes)) as unknown };
  } catch {
    return { error: "invalid" as const };
  }
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin") ?? "";
  if (!origin || !allowedOrigins.includes(origin)) {
    return new Response("Origin not allowed", { status: 403 });
  }
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: responseHeaders(origin) });
  }
  if (request.method !== "POST") {
    return jsonResponse(405, { error: "Method not allowed." }, origin);
  }
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return jsonResponse(415, { error: "Envie os dados no formato JSON." }, origin);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const redirectTo = Deno.env.get("CLIENT_INVITE_REDIRECT_URL");
  if (!supabaseUrl || !anonKey || !serviceRoleKey || !redirectTo) {
    console.error("Client invitation function is missing a required server-side setting.");
    return jsonResponse(503, { error: "O serviço de convites está temporariamente indisponível." }, origin);
  }

  let redirectUrl: URL;
  try {
    redirectUrl = new URL(redirectTo);
  } catch {
    console.error("Client invitation redirect URL is invalid.");
    return jsonResponse(503, { error: "O serviço de convites está temporariamente indisponível." }, origin);
  }
  if (!allowedOrigins.includes(redirectUrl.origin)) {
    console.error("Client invitation redirect URL origin is not allowed.");
    return jsonResponse(503, { error: "O serviço de convites está temporariamente indisponível." }, origin);
  }

  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return jsonResponse(401, { error: "Autenticação necessária." }, origin);

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: userData, error: userError } = await authClient.auth.getUser(token);
  if (userError || !userData.user) {
    return jsonResponse(401, { error: "Sua sessão expirou. Entre novamente." }, origin);
  }

  const { data: adminRecord, error: adminError } = await authClient
    .from("admin_users")
    .select("user_id")
    .eq("user_id", userData.user.id)
    .maybeSingle();
  if (adminError) {
    console.error("Client invitation administrator check failed.", adminError.message);
    return jsonResponse(503, { error: "Não foi possível verificar as permissões administrativas." }, origin);
  }
  if (!adminRecord) return jsonResponse(403, { error: "Somente administradores podem enviar convites." }, origin);

  const parsedBody = await readJsonBody(request);
  if ("error" in parsedBody) {
    return jsonResponse(parsedBody.error === "too_large" ? 413 : 400, { error: "Revise os dados enviados." }, origin);
  }

  const body = parsedBody.body;
  if (!body || typeof body !== "object" || Array.isArray(body) || !isUuid((body as Record<string, unknown>).clientId)) {
    return jsonResponse(400, { error: "O cadastro do cliente é inválido." }, origin);
  }
  const clientId = (body as { clientId: string }).clientId;

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: client, error: clientError } = await adminClient
    .from("clients")
    .select("id, auth_user_id, email")
    .eq("id", clientId)
    .maybeSingle();
  if (clientError) {
    console.error("Client invitation profile lookup failed.", clientError.message);
    return jsonResponse(503, { error: "Não foi possível carregar o cadastro do cliente." }, origin);
  }
  if (!client) return jsonResponse(404, { error: "Cadastro de cliente não encontrado." }, origin);
  if (client.auth_user_id) return jsonResponse(409, { error: "Este cliente já possui uma conta vinculada." }, origin);

  const { data: invitedUser, error: inviteError } = await adminClient.auth.admin.inviteUserByEmail(
    client.email,
    { redirectTo },
  );
  if (inviteError || !invitedUser.user) {
    if (inviteError?.status === 422) {
      return jsonResponse(409, { error: "Este e-mail já possui uma conta Supabase e precisa de análise administrativa." }, origin);
    }
    console.error("Client invitation email could not be sent.", inviteError?.message ?? "No invited user returned.");
    return jsonResponse(502, { error: "Não foi possível enviar o convite. O perfil foi mantido para uma nova tentativa." }, origin);
  }

  const { data: linkedClient, error: linkError } = await adminClient
    .from("clients")
    .update({ auth_user_id: invitedUser.user.id })
    .eq("id", client.id)
    .is("auth_user_id", null)
    .select("id")
    .maybeSingle();
  if (linkError || !linkedClient) {
    console.error("Client invitation account link failed.", linkError?.message ?? "The client profile was linked concurrently.");
    return jsonResponse(503, { error: "O convite foi gerado, mas o vínculo da conta não foi confirmado. Contate o administrador do sistema." }, origin);
  }

  return jsonResponse(200, { ok: true }, origin);
});
