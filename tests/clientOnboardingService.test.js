import test from "node:test";
import assert from "node:assert/strict";
import { createClientOnboardingService } from "../src/services/clientOnboardingService.js";

test("submits only onboarding fields to the authenticated completion function", async () => {
  let invocation;
  const payload = {
    name: "Ana Client",
    company: "Example Co",
    title: "Commerce migration",
    description: "We need to modernize the online sales flow.",
    objectives: "Improve conversion.",
    additionalInfo: "",
  };
  const result = { ok: true };
  const service = createClientOnboardingService(() => ({
    functions: {
      invoke: async (...args) => {
        invocation = args;
        return { data: result, error: null };
      },
    },
  }));

  assert.equal(await service.completeClientOnboarding(payload), result);
  assert.deepEqual(invocation, ["complete-client-onboarding", { body: payload }]);
  assert.equal("auth_user_id" in invocation[1].body, false);
});

test("maps unverified and server failures to safe onboarding feedback", async () => {
  for (const [status, message] of [
    [403, "Confirme seu e-mail antes de enviar a proposta."],
    [500, "Não foi possível concluir o cadastro agora. Seus dados continuam disponíveis para uma nova tentativa."],
  ]) {
    const service = createClientOnboardingService(() => ({
      functions: {
        invoke: async () => ({ data: null, error: { context: { status }, message: "internal detail" } }),
      },
    }));

    await assert.rejects(service.completeClientOnboarding({}), { message });
  }
});
