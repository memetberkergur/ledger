import { cardBalance, currentMonth, shift } from "./model.js?v=1.0.2";

const DEVICE = "ledger-alert-device";
let pendingUpdate = Promise.resolve();

function reminderCards(state, month = currentMonth()) {
  const months = [-1, 0, 1].map(offset => shift(month, offset));
  return state.entries.filter(row => row.kind === "card" && row.cardAlerts && row.closingDay)
    .map(card => ({
      name: card.title.trim(),
      day: card.closingDay,
      paymentDays: card.paymentDays ?? 10,
      unpaidMonths: months.filter(period => {
        const balance = cardBalance(state, card.id, period);
        return balance.hasStatement && balance.closing > 0;
      }),
    }));
}

export function reminderSettings(state, month = currentMonth()) {
  const recurring = state.entries.filter(row => ["salary", "income", "fixed"].includes(row.kind) &&
    row.regularAlert && row.reminderDay).map(row => ({
      name: row.title.trim(), kind: row.kind, day: row.reminderDay, lead: row.reminderLead,
      start: row.month, end: row.months ? shift(row.month, row.months - 1) : null,
    }));
  return { cards: reminderCards(state, month), recurring };
}

export function alertsEnabled() {
  return Boolean(localStorage.getItem(DEVICE));
}

async function request(action, body) {
  const options = body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  };
  const response = await fetch("/api/alerts/" + action, options);
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("Bildirim servisi çalışmıyor. Yerelde Ledger’ı Wrangler ile açın.");
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Bildirim işlemi tamamlanamadı.");
  return data;
}

function decodeKey(key) {
  const padded = key.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(key.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), char => char.charCodeAt(0));
}

function newDevice() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)),
    byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function alertContext() {
  if (!window.isSecureContext || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    throw new Error("iPhone’da Ledger’ı güvenilen HTTPS adresinden ana ekrana ekleyip simgesinden açın.");
  }
  if (Notification.permission === "denied") {
    throw new Error("Bildirim izni kapalı. iPhone veya tarayıcı ayarlarından izin verin.");
  }
  await navigator.serviceWorker.register("/sw.js");
  const [{ publicKey }, registration] = await Promise.all([request("key"), navigator.serviceWorker.ready]);
  return { registration, key: decodeKey(publicKey), subscription: await registration.pushManager.getSubscription() };
}

function schedule(device, subscription, state) {
  return request("subscribe", { device, subscription: subscription.toJSON(),
    ...reminderSettings(state), zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
}

function updateInOrder(work) {
  const result = pendingUpdate.then(work);
  pendingUpdate = result.catch(() => {});
  return result;
}

export async function enableAlerts(context, state) {
  if (!context.subscription) {
    // Calling subscribe directly from the button click retains Safari's user gesture.
    context.subscription = await context.registration.pushManager.subscribe({
      userVisibleOnly: true, applicationServerKey: context.key,
    });
  }
  return updateInOrder(async () => {
    const device = localStorage.getItem(DEVICE) || newDevice();
    const result = await schedule(device, context.subscription, state);
    localStorage.setItem(DEVICE, device);
    return result;
  });
}

export function syncAlerts(state) {
  return updateInOrder(async () => {
    const device = localStorage.getItem(DEVICE);
    if (!device || !("serviceWorker" in navigator)) return;
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    if (subscription) await schedule(device, subscription, state);
  });
}

export function disableAlerts(context) {
  return updateInOrder(async () => {
    const device = localStorage.getItem(DEVICE);
    if (device) await request("disable", { device });
    if (context.subscription) await context.subscription.unsubscribe();
    context.subscription = null;
    localStorage.removeItem(DEVICE);
  });
}

export function sendTestAlert() {
  return request("test", { device: localStorage.getItem(DEVICE) });
}
