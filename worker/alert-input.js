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

const monthPattern = /^2[01]\d{2}-(0[1-9]|1[0-2])$/;
const validDay = day => Number.isInteger(day) && day >= 1 && day <= 31;
const validMonth = month => typeof month === "string" && monthPattern.test(month);
const validName = name => typeof name === "string" && name.trim() && name.length <= 100;

function cardInput(card) {
  if (!validName(card?.name) || !validDay(card.day) || !validDay(card.paymentDays) ||
      !Array.isArray(card.unpaidMonths) || card.unpaidMonths.length > 3 ||
      !card.unpaidMonths.every(validMonth)) {
    throw new TypeError("Kart hatırlatma ayarları geçersiz.");
  }
  return { name: card.name.trim(), day: card.day, paymentDays: card.paymentDays,
    unpaidMonths: [...new Set(card.unpaidMonths)].sort() };
}

function recurringInput(item) {
  if (!validName(item?.name) || !["salary", "income", "fixed"].includes(item.kind) ||
      !validDay(item.day) || ![0, 1, 3, 7, 10].includes(item.lead) || !validMonth(item.start) ||
      (item.end !== null && (!validMonth(item.end) || item.end < item.start))) {
    throw new TypeError("Düzenli hatırlatma ayarları geçersiz.");
  }
  return { name: item.name.trim(), kind: item.kind, day: item.day, lead: item.lead,
    start: item.start, end: item.end };
}

export function reminderInput(data) {
  if (!validTimeZone(data.zone)) throw new TypeError("Saat dilimi geçersiz.");
  const common = { subscription: subscriptionDetails(data.subscription), zone: data.zone };
  if (data.cards === undefined && data.recurring === undefined) {
    return { ...common, days: normalizeDays(data.days) };
  }
  if (!Array.isArray(data.cards) || !Array.isArray(data.recurring) ||
      data.cards.length + data.recurring.length > 200) {
    throw new TypeError("Hatırlatma listesi geçersiz.");
  }
  return { ...common, cards: data.cards.map(cardInput), recurring: data.recurring.map(recurringInput) };
}

export async function readAlertJson(request, maxBytes = 4096) {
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
    if (length > maxBytes) {
      await reader.cancel();
      throw new TypeError("Bildirim isteği çok büyük.");
    }
    text += decoder.decode(value, { stream: true });
  }
  return JSON.parse(text + decoder.decode());
}
