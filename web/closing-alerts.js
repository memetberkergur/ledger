const DEVICE = "ledger-alert-device";
let pendingUpdate = Promise.resolve();

export const alertDays = entries => [...new Set(entries.filter(row => row.kind === "card" &&
  Number.isInteger(row.closingDay) && row.closingDay >= 1 && row.closingDay <= 31)
  .map(row => row.closingDay))].sort((a, b) => a - b);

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

function schedule(device, subscription, entries) {
  return request("subscribe", { device, subscription: subscription.toJSON(),
    days: alertDays(entries), zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
}

function updateInOrder(work) {
  const result = pendingUpdate.then(work);
  pendingUpdate = result.catch(() => {});
  return result;
}

export async function enableAlerts(context, entries) {
  if (!context.subscription) {
    // Calling subscribe directly from the button click retains Safari's user gesture.
    context.subscription = await context.registration.pushManager.subscribe({
      userVisibleOnly: true, applicationServerKey: context.key,
    });
  }
  return updateInOrder(async () => {
    const device = localStorage.getItem(DEVICE) || newDevice();
    const result = await schedule(device, context.subscription, entries);
    localStorage.setItem(DEVICE, device);
    return result;
  });
}

export function syncAlerts(entries) {
  return updateInOrder(async () => {
    const device = localStorage.getItem(DEVICE);
    if (!device || !("serviceWorker" in navigator)) return;
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    if (subscription) await schedule(device, subscription, entries);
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
