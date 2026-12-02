import test from "node:test";
import assert from "node:assert/strict";
import { createAuthService } from "../src/services/authService.js";
import { getSignInErrorMessage, getSignUpErrorMessage } from "../src/lib/errors.js";

test("signs up with a confirmation redirect, display name, and CAPTCHA token", async () => {
  let credentials;
  const result = { user: { id: "user-1", identities: [{}] }, session: null };
  const service = createAuthService(() => ({
    auth: {
      signUp: async (input) => {
        credentials = input;
        return { data: result, error: null };
      },
    },
  }));

  assert.equal(await service.signUp({
    email: "person@example.com",
    password: "a-secure-password",
    name: "Person Name",
    captchaToken: "turnstile-token",
    emailRedirectTo: "https://example.com/cliente?complete=1",
  }), result);
  assert.deepEqual(credentials, {
    email: "person@example.com",
    password: "a-secure-password",
    options: {
      data: { full_name: "Person Name" },
      emailRedirectTo: "https://example.com/cliente?complete=1",
      captchaToken: "turnstile-token",
    },
  });
});

test("resends signup confirmation with CAPTCHA and a safe callback", async () => {
  let credentials;
  const service = createAuthService(() => ({
    auth: {
      resend: async (input) => {
        credentials = input;
        return { data: {}, error: null };
      },
    },
  }));

  await service.resendSignupConfirmation("person@example.com", "turnstile-token", "https://example.com/cliente?complete=1");
  assert.deepEqual(credentials, {
    type: "signup",
    email: "person@example.com",
    options: {
      captchaToken: "turnstile-token",
      emailRedirectTo: "https://example.com/cliente?complete=1",
    },
  });
});

test("passes credentials to Supabase Auth and returns its session result", async () => {
  let credentials;
  const result = { user: { id: "user-1" }, session: { access_token: "mock-token" } };
  const service = createAuthService(() => ({
    auth: {
      signInWithPassword: async (input) => {
        credentials = input;
        return { data: result, error: null };
      },
    },
  }));

  assert.equal(await service.signIn("person@example.com", "password"), result);
  assert.deepEqual(credentials, { email: "person@example.com", password: "password" });
});

test("requests password recovery with a CAPTCHA token and configured redirect", async () => {
  const calls = [];
  const service = createAuthService(() => ({
    auth: {
      resetPasswordForEmail: async (...args) => {
        calls.push(["resetPasswordForEmail", ...args]);
        return { error: null };
      },
      updateUser: async (...args) => {
        calls.push(["updateUser", ...args]);
        return { error: null };
      },
    },
  }));

  await service.requestPasswordReset(
    "person@example.com",
    "https://example.com/cliente?recovery=1",
    "turnstile-token",
  );
  await service.updatePassword("a-new-secure-password");

  assert.deepEqual(calls, [
    ["resetPasswordForEmail", "person@example.com", {
      redirectTo: "https://example.com/cliente?recovery=1",
      captchaToken: "turnstile-token",
    }],
    ["updateUser", { password: "a-new-secure-password" }],
  ]);
});

test("requires both Supabase access checks and resolves the authorized profile", async () => {
  const calls = [];
  const results = {
    admin_users: { data: null, error: null },
    clients: { data: { id: "client-1", name: "Client", email: "client@example.com" }, error: null },
  };
  const service = createAuthService(() => ({
    from(table) {
      return {
        select(columns) {
          calls.push({ table, columns });
          return {
            eq(column, value) {
              calls.push({ column, value });
              return { maybeSingle: async () => results[table] };
            },
          };
        },
      };
    },
  }));

  assert.deepEqual(await service.getAccessProfile("user-1"), {
    role: "client",
    client: { id: "client-1", name: "Client", email: "client@example.com" },
  });
  assert.deepEqual(calls, [
    { table: "admin_users", columns: "user_id" },
    { column: "user_id", value: "user-1" },
    { table: "clients", columns: "id, name, email" },
    { column: "auth_user_id", value: "user-1" },
  ]);
});

test("does not query client profiles for an administrator", async () => {
  const tables = [];
  const service = createAuthService(() => ({
    from(table) {
      tables.push(table);
      return {
        select() {
          return {
            eq() {
              return { maybeSingle: async () => ({ data: { user_id: "admin-1" }, error: null }) };
            },
          };
        },
      };
    },
  }));

  assert.deepEqual(await service.getAccessProfile("admin-1"), { role: "admin", client: null });
  assert.deepEqual(tables, ["admin_users"]);
});

test("does not query permissions without an authenticated user id", async () => {
  const service = createAuthService(() => {
    throw new Error("client should not be requested");
  });
  await assert.rejects(service.getAccessProfile(null), /identificar/);
});

test("shows safe authentication feedback instead of raw provider errors", () => {
  assert.equal(getSignInErrorMessage({ code: "invalid_credentials", message: "provider detail" }), "E-mail ou senha inválidos.");
  assert.equal(getSignInErrorMessage({ message: "provider detail" }), "Não foi possível iniciar a sessão. Verifique a conexão e tente novamente.");
  assert.equal(getSignUpErrorMessage({ code: "weak_password" }), "A senha não atende aos requisitos configurados no Supabase. Escolha uma senha mais forte e tente novamente.");
  assert.equal(getSignUpErrorMessage({ code: "user_already_exists" }), "Este e-mail já possui uma conta. Entre ou use “Esqueci minha senha”.");
  assert.equal(getSignUpErrorMessage({ code: "captcha_failed" }), "A verificação antirobô expirou ou não foi validada. Tente novamente.");
});
