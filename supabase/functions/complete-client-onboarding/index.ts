import { createClient } from "npm:@supabase/supabase-js@2";
import { readJsonBody } from "../_shared/readJsonBody.js";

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

function validate(body: unknown) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const data = body as Record<string, unknown>;
  const stringFields = ["name", "company", "title", "description"] as const;
  if (stringFields.some((field) => typeof data[field] !== "string")) return null;
  if (data.objectives !== undefined && typeof data.objectives !== "string") return null;
  if (data.additionalInfo !== undefined && typeof data.additionalInfo !== "string") return null;

  const name = (data.name as string).trim();
  const company = (data.company as string).trim();
  const title = (data.title as string).trim();
  const description = (data.description as string).trim();
  const objectives = typeof data.objectives === "string" ? data.objectives.trim() : "";
  const additionalInfo = typeof data.additionalInfo === "string" ? data.additionalInfo.trim() : "";

  if (name.length < 2 || name.length > 160) return null;
  if (company.length < 2 || company.length > 160) return null;
  if (title.length < 2 || title.length > 180) return null;
  if (description.length < 20 || description.length > 4500) return null;
  if (objectives.length > 1000 || additionalInfo.length > 1000) return null;

  const completeDescription = [
    description,
    objectives && `Objetivos desejados:\n${objectives}`,
    additionalInfo && `Informações adicionais:\n${additionalInfo}`,
  ].filter(Boolean).join("\n\n");
  if (completeDescription.length > 5000) return null;

  return { name, company, title, description: completeDescription };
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
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error("Client onboarding function is missing a required server-side setting.");
    return jsonResponse(503, { error: "O serviço de cadastro está temporariamente indisponível." }, origin);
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
  if (!userData.user.email || !userData.user.email_confirmed_at) {
    return jsonResponse(403, { error: "Confirme seu e-mail antes de enviar a proposta." }, origin);
  }

  const parsedBody = await readJsonBody(request);
  if ("error" in parsedBody) {
    return jsonResponse(parsedBody.error === "too_large" ? 413 : 400, { error: "Revise os dados enviados." }, origin);
  }
  const input = validate(parsedBody.body);
  if (!input) return jsonResponse(400, { error: "Confira os dados obrigatórios da proposta." }, origin);

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: adminProfile, error: adminProfileError } = await adminClient
    .from("admin_users")
    .select("user_id")
    .eq("user_id", userData.user.id)
    .maybeSingle();
  if (adminProfileError) {
    console.error("Client onboarding authorization check failed.", adminProfileError.message);
    return jsonResponse(503, { error: "O serviço de cadastro está temporariamente indisponível." }, origin);
  }
  if (adminProfile) {
    return jsonResponse(409, { error: "Esta conta não pode realizar um cadastro de cliente." }, origin);
  }

  const { error: completionError } = await adminClient.rpc("complete_client_onboarding", {
    p_auth_user_id: userData.user.id,
    p_name: input.name,
    p_email: userData.user.email,
    p_company: input.company,
    p_project_title: input.title,
    p_description: input.description,
  });
  if (completionError) {
    if (completionError.code === "22023") {
      return jsonResponse(400, { error: "Confira os dados obrigatórios da proposta." }, origin);
    }
    if (completionError.code === "23505") {
      return jsonResponse(409, { error: "Este e-mail já está associado a um cadastro existente." }, origin);
    }
    console.error("Client onboarding database operation failed.", completionError.message);
    return jsonResponse(500, { error: "Não foi possível concluir o cadastro agora." }, origin);
  }

  return jsonResponse(200, { ok: true }, origin);
});
