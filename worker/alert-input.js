import { normalizeDays, validTimeZone } from "./alert-schedule.js";

export const validDevice = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

function allowedEndpoint(url) {
  if (url.protocol !== "https:" || url.port || url.username || url.password || url.hash) return false;
  const host = url.hostname;
  const path = url.pathname;
  return (host.endsWith(".push.apple.com") && path.length > 1) ||
    (host === "fcm.googleapis.com" && /^\/(fcm\/send|wp)\/.+/.test(path)) ||
    (host === "updates.push.services.mozilla.com" && path.startsWith("/wpush/"));
}

export function subscriptionDetails(input) {
  const { endpoint, keys, expirationTime } = input || {};
  if (typeof endpoint !== "string" || endpoint.length > 1600 ||
      !/^[A-Za-z0-9_-]{87}$/.test(keys?.p256dh) || !/^[A-Za-z0-9_-]{22}$/.test(keys?.auth)) {
    throw new TypeError("Bildirim aboneliği geçersiz.");
  }
  const url = new URL(endpoint);
  if (!allowedEndpoint(url)) throw new TypeError("Bu bildirim sağlayıcısı desteklenmiyor.");
  return { endpoint: url.href, keys: { p256dh: keys.p256dh, auth: keys.auth },
    expirationTime: Number.isFinite(expirationTime) ? expirationTime : null };
}

export function reminderInput(data) {
  if (!validTimeZone(data.zone)) throw new TypeError("Saat dilimi geçersiz.");
  return { subscription: subscriptionDetails(data.subscription), days: normalizeDays(data.days), zone: data.zone };
}

export async function readAlertJson(request) {
  if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json" || !request.body) {
    throw new TypeError("Geçersiz bildirim isteği.");
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let text = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 4096) {
      await reader.cancel();
      throw new TypeError("Bildirim isteği çok büyük.");
    }
    text += decoder.decode(value, { stream: true });
  }
  return JSON.parse(text + decoder.decode());
}
