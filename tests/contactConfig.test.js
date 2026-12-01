import test from "node:test";
import assert from "node:assert/strict";
import { getWhatsAppUrl, normalizeWhatsAppNumber } from "../src/config/contact.js";

test("normalizes a confirmed WhatsApp number and creates a direct chat URL", () => {
  assert.equal(normalizeWhatsAppNumber("+55 (11) 99999-1234"), "5511999991234");
  assert.equal(getWhatsAppUrl("5511999991234"), "https://wa.me/5511999991234");
});

test("does not create a WhatsApp link for an absent or invalid number", () => {
  assert.equal(normalizeWhatsAppNumber(""), "");
  assert.equal(normalizeWhatsAppNumber("123"), "");
  assert.equal(getWhatsAppUrl(""), null);
});
