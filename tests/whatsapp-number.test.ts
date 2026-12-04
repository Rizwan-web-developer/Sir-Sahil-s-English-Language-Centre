import test from "node:test";
import assert from "node:assert/strict";

import { isValidPakistaniWhatsApp, normalizePakistaniNumber } from "../lib/whatsapp/number";
import { normalizeStudentCode } from "../lib/utils/barcode";

test("normalises local 03 numbers to 92", () => {
  assert.equal(normalizePakistaniNumber("0300-1234567"), "923001234567");
  assert.equal(normalizePakistaniNumber("03001234567"), "923001234567");
});

test("normalises 10-digit and 0092 numbers", () => {
  assert.equal(normalizePakistaniNumber("3001234567"), "923001234567");
  assert.equal(normalizePakistaniNumber("00923001234567"), "923001234567");
  assert.equal(normalizePakistaniNumber("+92 300 1234567"), "923001234567");
});

test("rejects invalid WhatsApp numbers", () => {
  assert.equal(normalizePakistaniNumber(""), null);
  assert.equal(normalizePakistaniNumber(null), null);
  assert.equal(normalizePakistaniNumber("12345"), null);
  assert.equal(normalizePakistaniNumber("0300123456789"), null);
  assert.equal(isValidPakistaniWhatsApp("03001234567"), true);
  assert.equal(isValidPakistaniWhatsApp("12345"), false);
});

test("student barcode input resolves to the SELC code", () => {
  assert.equal(normalizeStudentCode("selc-0001"), "SELC-0001");
  assert.equal(normalizeStudentCode("1"), "SELC-0001");
  assert.equal(normalizeStudentCode("42"), "SELC-0042");
  assert.equal(normalizeStudentCode("SELC-0012"), "SELC-0012");
  assert.equal(normalizeStudentCode("  7 "), "SELC-0007");
});
