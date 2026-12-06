import assert from "node:assert/strict";
import test from "node:test";
import { applyChange } from "../web/budget-changes.js";
import { currentMonth, monthLabel, period, savings, shift } from "../web/model.js";
import { home, savingView } from "../web/views.js";

const month = "2025-12";
const opening = () => ({
  profile: { target: 35_000 }, payments: [], cardMonths: [],
  entries: [
    { kind: "salary", id: "salary", title: "Maaş", month, amount: 100_000 },
    { kind: "fixed", id: "rent", title: "Kira", month, amount: 20_000 },
    { kind: "loan", id: "loan", title: "Kredi", month, amount: 50_000, monthly: 5_000 },
    { kind: "card", id: "card", title: "Kart", month, bank: "QNB", amount: 0, limit: 200_000 },
    { kind: "installment", id: "plan", card: "card", title: "Taksit",
      month: "2025-11", index: 1, months: 4, amount: 10_000 },
  ],
});

test("planned expenses use installments until the statement arrives", () => {
  const state = opening();
  assert.equal(period(state, month).plannedOut, 35_000);
  state.cardMonths.push({ card: "card", month, total: 55_000, paid: 0 });
  const plan = period(state, month);
  assert.equal(plan.plannedOut, 80_000);
  assert.equal(plan.net, 20_000);
  assert.match(home(state, month), /<small>Bakiye<\/small>/);
  assert.doesNotMatch(home(state, month), /Gerçekleşen nakit|Bekleyen ödemeler|close-month/);
});

test("savings carry forward only after a month is explicitly closed", () => {
  const state = opening();
  const january = shift(month, 1);
  assert.equal(savings(state, january).total, 0);
  assert.match(savingView(state, month), /Aralık ayını kapat/);
  applyChange(state, "close-month", { month });
  assert.equal(savings(state, january).total, 65_000);
  assert.deepEqual(savings(state, month).closing, { income: 100_000, expenses: 35_000, net: 65_000 });

  state.entries[0].amount += 10_000;
  applyChange(state, "close-month", { month });
  assert.equal(savings(state, january).total, 65_000);
  assert.match(savingView(state, month), /Aralık ayını yeniden aç/);

  applyChange(state, "reopen-month", { month });
  assert.equal(savings(state, january).total, 0);
  applyChange(state, "close-month", { month });
  assert.equal(savings(state, january).total, 75_000);
});

test("a deficit carries to the next month and a future month cannot be closed", () => {
  const state = opening();
  state.entries[0].amount = 20_000;
  applyChange(state, "close-month", { month });
  assert.equal(savings(state, month).total, -15_000);
  const nextMonth = shift(month, 1);
  assert.equal(savings(state, nextMonth).total, -15_000);
  assert.equal(savings(state, month).closing.net, -15_000);
  assert.match(savingView(state, nextMonth), /savings-total[^>]*><small>Toplam birikim<\/small><strong><span class="negative">-/);
  state.entries[0].amount = 40_000;
  applyChange(state, "close-month", { month: nextMonth });
  assert.equal(savings(state, nextMonth).total, -10_000);
  assert.match(savingView(state, nextMonth), /<small>Ayın farkı<\/small>/);

  const future = shift(currentMonth(), 1);
  assert.throws(() => applyChange(state, "close-month", { month: future }), /Gelecek ay/);
  assert.doesNotMatch(savingView(state, future), /data-action="close-month"/);
  assert.ok(savingView(state, future).includes(monthLabel(future)));
});
