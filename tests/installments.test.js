import assert from "node:assert/strict";
import test from "node:test";
import { applyChange } from "../web/budget-changes.js";
import { reconcileInstallments } from "../web/installments.js";
import { cardBalance, period, statementRows } from "../web/model.js";
import { banking, bankStatement, home } from "../web/views.js";

const card = { kind: "card", id: "qnb", title: "QNB Kart", bank: "QNB", month: "2026-11", amount: 0, limit: 50000 };
const budget = () => ({ profile: {}, entries: [{ ...card }], payments: [], cardMonths: [] });
const plan = (month, index, digest, extra = {}) => ({
  id: "qnb-" + digest + "-0", card: "qnb", kind: "installment",
  title: "Mağaza", sourceTitle: "MAĞAZA", sourceDate: "08.08.2026",
  month, index, months: 6, amount: 1000, ...extra,
});
const november = plan("2026-11", 4, "aaaaaaaaaaaaaaaa");
const december = plan("2026-12", 5, "bbbbbbbbbbbbbbbb", {
  sourceTitle: "Mağaza", sourceDate: "08/08", amount: 1001,
});
const january = plan("2027-01", 6, "cccccccccccccccc");
const installments = (state, month) => period(state, month).outgoing.filter(row => row.kind === "installment");

function importStatement(state, rows, total = null, paid = 0) {
  const row = rows[0];
  applyChange(state, "entries", {
    entries: structuredClone(rows), import: true,
    statement: { card: row.card, month: row.month, total, paid, sourceDigest: row.id.split("-").at(-2) },
  });
}

test("November 4/6 advances through January 6/6 and leaves old debt separate", () => {
  const state = budget();
  importStatement(state, [november]);
  assert.deepEqual(installments(state, "2026-12").map(row => row.step), [5]);
  assert.equal(statementRows(installments(state, "2026-12"), card.id, "2026-12").length, 0);
  assert.equal(cardBalance(state, card.id, "2026-12").pastDue, 1000);

  importStatement(state, [december]);
  importStatement(state, [december]);
  assert.deepEqual(installments(state, "2026-11").map(row => [row.step, row.amount]), [[4, 1000]]);
  assert.deepEqual(installments(state, "2026-12").map(row => [row.step, row.amount]), [[5, 1001]]);
  assert.equal(cardBalance(state, card.id, "2026-12").newDue, 1001);
  assert.equal(cardBalance(state, card.id, "2026-12").pastDue, 1000);
  assert.deepEqual(installments(state, "2027-01").map(row => row.step), [6]);
  assert.match(home(state, "2027-01"), /data-group="Kredi kartı taksitleri"[\s\S]*data-group="QNB"[\s\S]*6\/6 taksit/);
  assert.doesNotMatch(banking(state, "2027-01"), /<h2>Taksitler<\/h2>|6\/6 taksit/);
  assert.doesNotMatch(bankStatement(state, card, "2027-01"), /6\/6 taksit/);

  importStatement(state, [january]);
  assert.equal(installments(state, "2027-01").length, 1);
  assert.equal(installments(state, "2027-02").length, 0);
  assert.match(bankStatement(state, card, "2027-01"), /6\/6 taksit/);
});

test("out-of-order imports preserve separate identical purchases", () => {
  const state = budget();
  const alternate = (row, amount) => ({ ...row, amount, id: row.id.replace(/0$/, "1") });
  importStatement(state, [december, alternate(december, 1000)]);
  importStatement(state, [november, alternate(november, 1000)]);
  assert.deepEqual(installments(state, "2026-11").map(row => row.step), [4, 4]);
  assert.deepEqual(installments(state, "2026-12").map(row => row.step), [5, 5]);
});

test("existing duplicate plans reconcile without losing their monthly amounts or ticks", () => {
  const state = budget();
  state.entries.push({ ...november }, { ...december });
  state.payments.push(december.id + ":2026-12");
  reconcileInstallments(state);
  reconcileInstallments(state);
  assert.deepEqual(installments(state, "2026-12").map(row => [row.step, row.amount, row.paid]), [[5, 1001, true]]);
  assert.equal(cardBalance(state, card.id, "2026-12").closing, 1000);
});

test("a PDF without a parsed statement total does not add projections to its booked expenses", () => {
  const state = budget();
  importStatement(state, [{ ...november, amount: 1_500_000 }], null, 1_500_000);
  assert.equal(period(state, "2026-12").plannedOut, 1_500_000);

  importStatement(state, [{
    ...december, kind: "expense", title: "December charges", amount: 5_577_802,
  }], null, 5_577_802);
  const plan = period(state, "2026-12");
  assert.equal(plan.balances[0].newDue, 5_577_802);
  assert.equal(plan.plannedOut, 5_577_802);
  assert.equal(plan.pending, 0);
  assert.equal(installments(state, "2026-12").length, 0);
  assert.deepEqual(installments(state, "2027-01").map(row => row.step), [6]);
});

test("a damaged PDF merchant glyph does not duplicate the 15,000 TL January projection", () => {
  const name = "UĞUR MOTORLU ARA!LAR";
  const clean = { ...november, index: 3, title: name, sourceTitle: name, amount: 1_500_000 };
  for (const missing of ["\u0005", "\ufffd", "☒"]) {
    const damagedName = "U" + missing + "UR MOTORLU ARA!LAR";
    const damaged = { ...december, index: 4, title: damagedName, sourceTitle: damagedName, amount: 1_500_000 };
    const assertJanuary = state => {
      assert.deepEqual(installments(state, "2027-01").map(row => [row.title, row.step, row.amount]),
        [[name, 5, 1_500_000]]);
    };
    const state = budget();
    importStatement(state, [damaged]);
    importStatement(state, [clean]);
    assertJanuary(state);

    const legacy = budget();
    legacy.entries.push({ ...damaged }, { ...clean });
    reconcileInstallments(legacy);
    assertJanuary(legacy);
  }
});

test("distinct readable merchants with the same dates and amount stay separate", () => {
  const state = budget();
  importStatement(state, [{ ...november, title: "Uğur Motorlu", sourceTitle: "Uğur Motorlu" }]);
  importStatement(state, [{ ...december, title: "Onur Motorlu", sourceTitle: "Onur Motorlu", amount: 1000 }]);
  reconcileInstallments(state);
  assert.deepEqual(installments(state, "2027-01").map(row => row.title), ["Uğur Motorlu", "Onur Motorlu"]);
});
