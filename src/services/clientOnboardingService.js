import { requireSupabase } from "../lib/supabase.js";

function getOnboardingError(status) {
  if (status === 400) return "Confira os dados obrigatórios da proposta.";
  if (status === 401) return "Sua sessão expirou. Entre novamente.";
  if (status === 403) return "Confirme seu e-mail antes de enviar a proposta.";
  if (status === 404) return "O serviço de cadastro ainda não foi publicado.";
  if (status === 409) return "Esta conta já está vinculada a um cadastro. Entre em contato com a RHIZAM.";
  if (status === 413) return "Os dados enviados excedem o limite permitido.";
  if (status === 429) return "Muitas tentativas. Aguarde um pouco e tente novamente.";
  if (status >= 500) return "Não foi possível concluir o cadastro agora. Seus dados continuam disponíveis para uma nova tentativa.";
  return "Não foi possível concluir o cadastro. Tente novamente.";
}

export function createClientOnboardingService(getClient) {
  return {
    async completeClientOnboarding(payload) {
      const { data, error } = await getClient().functions.invoke("complete-client-onboarding", {
        body: payload,
      });
      if (error) throw new Error(getOnboardingError(error.context?.status));
      return data;
    },
  };
}

const clientOnboardingService = createClientOnboardingService(requireSupabase);
export const completeClientOnboarding = (payload) =>
  clientOnboardingService.completeClientOnboarding(payload);
