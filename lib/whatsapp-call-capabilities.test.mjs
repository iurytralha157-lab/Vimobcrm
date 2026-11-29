import assert from "node:assert/strict";
import test from "node:test";
import { isWhatsAppCallSessionEnabled } from "./whatsapp-call-capabilities.ts";

const ownerId = "11111111-1111-4111-8111-111111111111";
const session = {
  provider: "evolution_go",
  owner_user_id: ownerId,
  is_active: true,
  advanced_settings: {},
};

test("calls require the server-projected flag for the active Evolution Go session owner", () => {
  const enabled = { ...session, advanced_settings: { whatsapp_calls_enabled: true } };
  assert.equal(isWhatsAppCallSessionEnabled(session, ownerId), false);
  assert.equal(isWhatsAppCallSessionEnabled(enabled, ownerId), true);
  assert.equal(isWhatsAppCallSessionEnabled(enabled, "another-user"), false);
  assert.equal(isWhatsAppCallSessionEnabled(enabled, null), false);
  assert.equal(isWhatsAppCallSessionEnabled({ ...enabled, provider: "evolution" }, ownerId), false);
  assert.equal(isWhatsAppCallSessionEnabled({ ...enabled, is_active: false }, ownerId), false);
});
