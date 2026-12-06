import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import test from "node:test";
import { nextNotification, nextReminder, normalizeDays, validTimeZone } from "../worker/alert-schedule.js";
import { readAlertJson, reminderInput, subscriptionDetails } from "../worker/alert-input.js";
import { reminderSettings } from "../web/closing-alerts.js";
import { createVapidKeys, sendPush } from "../worker/push-delivery.js";

const iso = time => new Date(time).toISOString();
const push = {
  endpoint: "https://web.push.apple.com/opaque-test",
  keys: { p256dh: "A".repeat(87), auth: "B".repeat(22) },
  expirationTime: null,
};

test("month-end clamping, deduplication and next-month scheduling", () => {
  const after = Date.parse("2028-02-28T07:00:00Z");
  const days = normalizeDays([31, 30, 31]);
  assert.deepEqual(days, [30, 31]);
  const next = nextReminder(days, "Europe/Istanbul", after);
  assert.equal(iso(next), "2028-02-29T06:00:00.000Z");
  assert.equal(iso(nextReminder(days, "Europe/Istanbul", next)), "2028-03-30T06:00:00.000Z");
  assert.equal(nextReminder([], "Europe/Istanbul", after), null);
});

test("local 09:00 follows DST", () => {
  const after = Date.parse("2027-03-13T12:00:00Z");
  assert.equal(iso(nextReminder([14], "America/New_York", after)), "2027-03-14T13:00:00.000Z");
  assert.equal(validTimeZone("Not/A_Time_Zone"), false);
});

test("accepts only supported push endpoints and schedule fields", () => {
  assert.deepEqual(reminderInput({ days: [3, 3], zone: "Europe/Istanbul", subscription: push, budget: 99 }),
    { days: [3], zone: "Europe/Istanbul", subscription: push });
  for (const endpoint of [
    "https://web.push.apple.com.example.com/opaque",
    "https://web.push.apple.com:8443/opaque",
    "http://web.push.apple.com/opaque",
    "https://fcm.googleapis.com/other/path",
  ]) {
    assert.throws(() => subscriptionDetails({ ...push, endpoint }));
  }
  assert.throws(() => normalizeDays([0, 32]));
});

test("rejects overlarge alert requests", async () => {
  const req = new Request("https://example.com", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify("x".repeat(5000)),
  });
  await assert.rejects(readAlertJson(req), /çok büyük/);
});

test("generates a VAPID public and private key in Web Push format", async () => {
  const { publicKey, privateKey } = await createVapidKeys();
  assert.match(publicKey, /^[A-Za-z0-9_-]{87}$/);
  assert.match(privateKey, /^[A-Za-z0-9_-]{43}$/);
});

test("encrypts the test notification and posts it without following redirects", async t => {
  const recipient = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const publicKey = Buffer.from(await crypto.subtle.exportKey("raw", recipient.publicKey)).toString("base64url");
  const details = { ...push, keys: {
    p256dh: publicKey, auth: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url"),
  } };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const request = new Request(url, init);
    assert.equal(request.method, "POST");
    assert.equal(request.redirect, "error");
    assert.equal(request.headers.get("Content-Encoding"), "aes128gcm");
    assert.match(request.headers.get("Authorization"), /^vapid /);
    assert.equal(request.headers.get("TTL"), "60");
    assert.equal((await request.arrayBuffer()).byteLength, 4096);
    return new Response(null, { status: 201 });
  });
  assert.equal(await sendPush(details, await createVapidKeys(), "test"), 201);
});

test("service worker displays the test notification", async () => {
  const listeners = new Map();
  let notification;
  const self = {
    addEventListener: (name, handler) => listeners.set(name, handler),
    registration: { showNotification: async (...values) => { notification = values; } },
  };
  runInNewContext(await readFile(new URL("../web/sw.js", import.meta.url), "utf8"), { self });
  let pending;
  listeners.get("push")({ data: { json: () => ({ kind: "test" }) }, waitUntil: task => { pending = task; } });
  await pending;
  assert.equal(notification[0], "Ledger");
  assert.equal(notification[1].tag, "ledger-test");
});

test("card closing alerts span months and payment alert waits until one day before due date", () => {
  const settings = {
    zone: "Europe/Istanbul", recurring: [],
    cards: [{ name: "QNB", day: 5, paymentDays: 10, unpaidMonths: ["2027-02"] }],
  };
  let after = Date.parse("2027-01-25T07:00:00Z");
  for (const [date, lead] of [["2027-01-26", 10], ["2027-02-02", 3], ["2027-02-04", 1]]) {
    const next = nextNotification(settings, after);
    assert.equal(iso(next.at), date + "T06:00:00.000Z");
    assert.match(next.body, new RegExp("QNB.*" + lead + " gün"));
    after = next.at;
  }
  const payment = nextNotification(settings, after);
  assert.equal(iso(payment.at), "2027-02-14T06:00:00.000Z");
  assert.match(payment.body, /QNB.*yarın/);
});

test("the dashboard payment status removes only the corresponding statement reminder", () => {
  const card = { kind: "card", id: "card", title: "QNB", cardAlerts: true, closingDay: 31, paymentDays: 10 };
  const february = { card: "card", month: "2027-02", total: 1_000, paid: 500 };
  const march = { card: "card", month: "2027-03", total: 2_000, paid: 0 };
  const state = { entries: [card], payments: [], cardMonths: [february, march] };
  const settings = () => ({ zone: "Europe/Istanbul", ...reminderSettings(state, "2027-03") });
  const after = Date.parse("2027-03-01T00:00:00Z");
  assert.deepEqual(settings().cards[0].unpaidMonths, ["2027-02", "2027-03"]);
  assert.equal(iso(nextNotification(settings(), after).at), "2027-03-09T06:00:00.000Z");
  february.paid = february.total;
  assert.deepEqual(settings().cards[0].unpaidMonths, ["2027-03"]);
  assert.equal(iso(nextNotification(settings(), after).at), "2027-03-21T06:00:00.000Z");
  card.cardAlerts = false;
  assert.equal(nextNotification(settings(), after), null);
});

test("recurring salary and rent respect lead times, start and end months", () => {
  const state = { entries: [
    { kind: "salary", title: "Maaş", month: "2027-03", months: 1,
      regularAlert: true, reminderDay: 3, reminderLead: 7 },
    { kind: "fixed", title: "Kira", month: "2027-03", months: 2,
      regularAlert: true, reminderDay: 31, reminderLead: 0 },
    { kind: "income", title: "Ek gelir", month: "2027-03",
      regularAlert: true, reminderDay: 1, reminderLead: 3 },
  ] };
  const input = reminderInput({
    subscription: push, zone: "Europe/Istanbul", ...reminderSettings(state, "2027-02"),
  });
  const first = nextNotification(input, Date.parse("2026-12-01T00:00:00Z"));
  assert.equal(iso(first.at), "2027-02-24T06:00:00.000Z");
  assert.match(first.body, /Maaş.*7 gün/);
  const income = nextNotification(input, first.at);
  assert.equal(iso(income.at), "2027-02-26T06:00:00.000Z");
  assert.match(income.body, /Ek gelir.*3 gün/);
  const rent = nextNotification(input, Date.parse("2027-04-29T00:00:00Z"));
  assert.equal(iso(rent.at), "2027-04-30T06:00:00.000Z");
  assert.match(rent.body, /Kira.*bugün/);
  assert.equal(nextNotification({ ...input, recurring: input.recurring.slice(0, 2) }, rent.at), null);
});
