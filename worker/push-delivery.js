import { buildPushPayload } from "@block65/webcrypto-web-push";

const SUBJECT = "https://ledger.memetberkergur.workers.dev";
const base64url = bytes => btoa(String.fromCharCode(...bytes))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");

export async function createVapidKeys() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const [publicKey, privateKey] = await Promise.all([
    crypto.subtle.exportKey("raw", pair.publicKey),
    crypto.subtle.exportKey("jwk", pair.privateKey),
  ]);
  return { subject: SUBJECT, publicKey: base64url(new Uint8Array(publicKey)), privateKey: privateKey.d };
}

export async function sendPush(subscription, keys, kind, body) {
  const isTest = kind === "test";
  const data = JSON.stringify({ kind, body });
  const init = await buildPushPayload({
    data,
    options: { ttl: isTest ? 60 : 3600, urgency: isTest ? "high" : "normal" },
  }, subscription, keys);
  const response = await fetch(subscription.endpoint, {
    ...init, redirect: "error", signal: AbortSignal.timeout(10_000),
  });
  await response.body?.cancel();
  return response.status;
}
