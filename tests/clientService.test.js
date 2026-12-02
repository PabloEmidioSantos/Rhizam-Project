import test from "node:test";
import assert from "node:assert/strict";
import { createClientInvitationService } from "../src/services/clientService.js";

test("invites a client using the authenticated Edge Function", async () => {
  let invocation;
  const result = { ok: true };
  const service = createClientInvitationService(() => ({
    functions: {
      invoke: async (...args) => {
        invocation = args;
        return { data: result, error: null };
      },
    },
  }));

  assert.equal(await service.inviteClient("3f36b31d-fb55-4855-bf4f-4e8a47fb6054"), result);
  assert.deepEqual(invocation, [
    "create-client-invitation",
    { body: { clientId: "3f36b31d-fb55-4855-bf4f-4e8a47fb6054" } },
  ]);
});

test("maps invite authorization and server errors to safe messages", async () => {
  for (const [status, message] of [
    [403, "Somente administradores podem enviar convites."],
    [503, "O serviço de convites está temporariamente indisponível."],
  ]) {
    const service = createClientInvitationService(() => ({
      functions: {
        invoke: async () => ({ data: null, error: { context: { status }, message: "internal detail" } }),
      },
    }));

    await assert.rejects(service.inviteClient("3f36b31d-fb55-4855-bf4f-4e8a47fb6054"), { message });
  }
});
