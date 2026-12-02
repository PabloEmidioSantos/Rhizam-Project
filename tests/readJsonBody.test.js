import test from "node:test";
import assert from "node:assert/strict";
import { readJsonBody } from "../supabase/functions/_shared/readJsonBody.js";

test("accepts valid JSON bodies larger than 16 KiB", async () => {
  const onboarding = {
    name: "名".repeat(160),
    company: "社".repeat(160),
    title: "案".repeat(180),
    description: "説".repeat(4500),
    objectives: "目".repeat(477),
    additionalInfo: "",
  };
  const combinedDescription = [
    onboarding.description,
    `Objetivos desejados:\n${onboarding.objectives}`,
  ].join("\n\n");
  const body = JSON.stringify(onboarding);
  assert.equal(combinedDescription.length, 5000);
  assert.ok(new TextEncoder().encode(body).byteLength > 16_384);

  const result = await readJsonBody(new Request("http://localhost", {
    method: "POST",
    body,
  }));

  assert.deepEqual(result, { body: onboarding });
});

test("rejects JSON bodies larger than 64 KiB", async () => {
  const body = JSON.stringify({ value: "x".repeat(65_536) });
  const result = await readJsonBody(new Request("http://localhost", {
    method: "POST",
    body,
  }));

  assert.deepEqual(result, { error: "too_large" });
});

test("rejects malformed JSON", async () => {
  const result = await readJsonBody(new Request("http://localhost", {
    method: "POST",
    body: "{",
  }));

  assert.deepEqual(result, { error: "invalid" });
});
