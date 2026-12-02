import { createManagedRecord, deleteManagedRecord, listManagedRecords, updateManagedRecord } from "./managedDataService.js";
import { requireSupabase } from "../lib/supabase.js";

export const listClients = (options) => listManagedRecords("clients", options);
export const createClient = (payload) => createManagedRecord("clients", payload);
export const updateClient = (id, payload) => updateManagedRecord("clients", id, payload);
export const deleteClient = (id) => deleteManagedRecord("clients", id);

function getInvitationError(status) {
  if (status === 400) return "O cadastro do cliente é inválido.";
  if (status === 401) return "Sua sessão expirou. Entre novamente como administrador.";
  if (status === 403) return "Somente administradores podem enviar convites.";
  if (status === 404) return "O serviço de convites ainda não foi publicado.";
  if (status === 409) return "Este cliente já está vinculado ou o e-mail já possui uma conta Supabase.";
  if (status >= 500) return "O serviço de convites está temporariamente indisponível.";
  return "Não foi possível enviar o convite. Tente novamente.";
}

export function createClientInvitationService(getClient) {
  return {
    async inviteClient(clientId) {
      if (typeof clientId !== "string" || !clientId) {
        throw new Error("Cadastro de cliente inválido.");
      }
      const { data, error } = await getClient().functions.invoke("create-client-invitation", {
        body: { clientId },
      });
      if (error) throw new Error(getInvitationError(error.context?.status));
      return data;
    },
  };
}

const clientInvitationService = createClientInvitationService(requireSupabase);
export const inviteClient = (clientId) => clientInvitationService.inviteClient(clientId);
