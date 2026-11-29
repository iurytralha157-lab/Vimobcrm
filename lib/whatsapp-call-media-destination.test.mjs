import assert from "node:assert/strict";
import test from "node:test";
import { assertWhatsAppCallMediaDestination } from "./whatsapp-call-media-destination.ts";

const productionHost = "evogo.vettercompany.com.br";
const canaryHost = "evogo-canary.vettercompany.com.br";

test("only configured media hosts are accepted", () => {
  assert.doesNotThrow(() => assertWhatsAppCallMediaDestination(
    `wss://${productionHost}/call/media?token=production-ticket`,
    productionHost,
    ` ${canaryHost.toUpperCase()} `,
  ));
  assert.doesNotThrow(() => assertWhatsAppCallMediaDestination(
    `wss://${canaryHost}/call/media?token=canary-ticket`,
    productionHost,
    ` ${canaryHost.toUpperCase()} `,
  ));
  assert.throws(() => assertWhatsAppCallMediaDestination(
    `wss://${productionHost}/call/media?token=production-ticket`,
  ), /Destino de áudio não autorizado/);
});

test("media ticket destination rejects unknown hosts and weakened URL shapes", () => {
  for (const url of [
    "wss://attacker.example/call/media?token=ticket",
    `ws://${canaryHost}/call/media?token=ticket`,
    `wss://${canaryHost}:8443/call/media?token=ticket`,
    `wss://user@${canaryHost}/call/media?token=ticket`,
    `wss://${canaryHost}/other/call/media?token=ticket`,
    `wss://${canaryHost}/call/media?token=ticket&other=1`,
    `wss://${canaryHost}/call/media?token=ticket&token=again`,
    `wss://${canaryHost}/call/media?token=`,
    `wss://${canaryHost}/call/media?token=ticket#fragment`,
  ]) {
    assert.throws(
      () => assertWhatsAppCallMediaDestination(url, productionHost, canaryHost),
      /Destino de áudio não autorizado/,
      url,
    );
  }
});

test("allows only the explicitly configured IPv4 loopback port from a loopback browser", () => {
  const url = "ws://127.0.0.1:33283/call/media?token=temporary";
  assert.doesNotThrow(() => assertWhatsAppCallMediaDestination(url, "127.0.0.1:33283", undefined, true));
  assert.throws(() => assertWhatsAppCallMediaDestination(url, "127.0.0.1:33283"));
  assert.throws(() => assertWhatsAppCallMediaDestination(url, "127.0.0.1", undefined, true));
  assert.throws(() => assertWhatsAppCallMediaDestination(url.replace("33283", "33284"), "127.0.0.1:33283", undefined, true));
  assert.throws(() => assertWhatsAppCallMediaDestination("ws://eve.invalid:33283/call/media?token=temporary", "eve.invalid:33283", undefined, true));
});
