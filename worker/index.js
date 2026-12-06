import { readAlertJson, reminderInput, validDevice } from "./alert-input.js";
import { alertObject } from "./ledger-alerts.js";

export { LedgerAlerts } from "./ledger-alerts.js";

function reply(data, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

const operations = { subscribe: true, test: true, disable: true };

async function alertRequest(request, env, url) {
  const action = url.pathname.slice("/api/alerts/".length);
  if (action === "key" && request.method === "GET") {
    const { publicKey } = await alertObject(env.ALERTS, "vapid-v1").vapid();
    return reply({ publicKey });
  }
  if (!Object.hasOwn(operations, action) || request.method !== "POST") {
    return reply({ error: "Bildirim işlemi bulunamadı." }, 404);
  }
  if (request.headers.get("Origin") !== url.origin) {
    return reply({ error: "İstek kaynağı geçersiz." }, 403);
  }
  let data;
  let settings;
  try {
    data = await readAlertJson(request, action === "subscribe" ? 96_000 : 4096);
    if (!validDevice(data?.device)) throw new TypeError("Bildirim kimliği geçersiz.");
    if (action === "subscribe") settings = reminderInput(data);
  } catch (error) {
    return reply({ error: error instanceof SyntaxError ? "Geçersiz bildirim isteği." : error.message }, 400);
  }
  const object = alertObject(env.ALERTS, "device:" + data.device);
  const result = action === "subscribe" ? await object.subscribe(settings) : await object[action]();
  return reply(result, result.status || 200);
}

export default {
  async fetch(request, env) {
    try {
      return await alertRequest(request, env, new URL(request.url));
    } catch {
      return reply({ error: "Bildirim servisine ulaşılamadı. Lütfen tekrar deneyin." }, 503);
    }
  },
};
