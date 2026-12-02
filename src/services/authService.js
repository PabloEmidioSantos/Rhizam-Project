
import { requireSupabase } from "../lib/supabase.js";

export function createAuthService(getClient) {
  return {
    async signUp({ email, password, name, captchaToken, emailRedirectTo }) {
      const { data, error } = await getClient().auth.signUp({
        email,
        password,
        options: {
          data: { full_name: name },
          emailRedirectTo,
          captchaToken,
        },
      });

      if (error) throw error;

      return data;
    },

    async resendSignupConfirmation(email, captchaToken, emailRedirectTo) {
      const { data, error } = await getClient().auth.resend({
        type: "signup",
        email,
        options: { captchaToken, emailRedirectTo },
      });

      if (error) throw error;

      return data;
    },

    async signIn(email, password) {
      const { data, error } = await getClient().auth.signInWithPassword({
        email,
        password,
      });

      if (error) throw error;

      return data;
    },

    async requestPasswordReset(email, redirectTo, captchaToken) {
      const { error } = await getClient().auth.resetPasswordForEmail(email, {
        redirectTo,
        captchaToken,
      });

      if (error) throw error;
    },

    async updatePassword(password) {
      const { error } = await getClient().auth.updateUser({ password });

      if (error) throw error;
    },

    async signOut() {
      const { error } = await getClient().auth.signOut();

      if (error) throw error;
    },

    async getAccessProfile(userId) {
      if (typeof userId !== "string" || !userId) {
        throw new Error(
          "Não foi possível identificar a conta autenticada."
        );
      }

      const client = getClient();

      // Primeiro verifica se o usuário é administrador.
      const { data: adminData, error: adminError } = await client
        .from("admin_users")
        .select("user_id")
        .eq("user_id", userId)
        .maybeSingle();

      if (adminError) throw adminError;

      // Administradores não precisam consultar a tabela de clientes.
      if (adminData) {
        return {
          role: "admin",
          client: null,
        };
      }

      // Só consulta clientes se o usuário não for administrador.
      const { data: clientData, error: clientError } = await client
        .from("clients")
        .select("id, name, email")
        .eq("auth_user_id", userId)
        .maybeSingle();

      if (clientError) throw clientError;

      return {
        role: clientData ? "client" : null,
        client: clientData,
      };
    },
  };
}

const authService = createAuthService(requireSupabase);

export const signUp = (...args) => authService.signUp(...args);
export const resendSignupConfirmation = (...args) =>
  authService.resendSignupConfirmation(...args);
export const signIn = (...args) => authService.signIn(...args);
export const requestPasswordReset = (...args) =>
  authService.requestPasswordReset(...args);
export const updatePassword = (...args) => authService.updatePassword(...args);
export const signOut = () => authService.signOut();
export const getAccessProfile = (userId) =>
  authService.getAccessProfile(userId);
