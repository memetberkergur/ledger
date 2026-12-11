import assert from "node:assert/strict";
import test from "node:test";
import { monthlyInstallmentLoad } from "../web/installment-chart.js";
import { parseStatement } from "../web/statement-parser.js";
import { applyChange } from "../web/budget-changes.js";
import { reconcileInstallments } from "../web/installments.js";
import { cardBalance, period, remaining, statementRows } from "../web/model.js";
import { banking, bankStatement, home, records } from "../web/views.js";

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
  assert.match(banking(state, "2027-01"), /<h2>Kredi kartı taksitleri<\/h2>[\s\S]*data-group="QNB"[\s\S]*6\/6 taksit/);
  assert.doesNotMatch(home(state, "2027-01"), /6\/6 taksit/);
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

test("remaining installment months shrink by one as the selected month advances", () => {
  const state = budget();
  importStatement(state, [{ ...november, index: 1 }]);
  const december = monthlyInstallmentLoad(state, "2026-12");
  const january = monthlyInstallmentLoad(state, "2027-01");
  assert.equal(december.length, 5);
  assert.equal(january.length, 4);
  assert.deepEqual(january, december.slice(1));
  assert.equal(january.at(-1).month, "2027-04");

  const html = banking(state, "2027-01");
  assert.match(html, /Kalan taksitler/);
  assert.doesNotMatch(html, /ay kaldı|Son taksit ayı/);
  assert.equal([...html.matchAll(/<abbr/g)].length, 4);
  assert.match(html, /class="installment-bars"/);
  assert.match(html, /<b>₺10<\/b>/);
  assert.doesNotMatch(banking(state, "2027-05"), /Kalan taksitler|installment-bars/);
});

test("grouped installment bars separate each bank without changing the monthly total", () => {
  const state = budget();
  state.entries.push({ ...card, id: "garanti", title: "Garanti Kart", bank: "Garanti BBVA" });
  importStatement(state, [november]);
  importStatement(state, [{
    ...november, id: "garanti-dddddddddddddddd-0", card: "garanti", index: 2, months: 3, amount: 800,
  }]);
  const [december, january] = monthlyInstallmentLoad(state, "2026-12");
  assert.deepEqual(Object.fromEntries(december.amounts), { QNB: 1000, "Garanti BBVA": 800 });
  assert.equal(december.total, 1800);
  assert.deepEqual(Object.fromEntries(january.amounts), { QNB: 1000 });
  const html = banking(state, "2026-12");
  assert.match(html, /class="installment-legend bank-bar-legend".*Garanti BBVA.*QNB.*class="installment-bars"/);
  assert.equal([...html.matchAll(/class="installment-bars"/g)].length, 2);
  assert.match(html, /Garanti BBVA · ₺8,00/);
  assert.match(html, /QNB · ₺10,00/);
});

test("the ring sizes each merchant by its share of the selected month's installments", () => {
  const state = budget();
  importStatement(state, [
    { ...november, title: "Marka A", amount: 1_000_000 },
    { ...november, id: november.id.replace(/0$/, "1"), title: "Marka A", amount: 500_000 },
    { ...november, id: november.id.replace(/0$/, "2"), title: "Marka B", amount: 500_000, index: 2, months: 3 },
  ]);
  const december = home(state, "2026-12");
  assert.match(december, /Bu ayın taksit dağılımı/);
  assert.match(december, /class="bank-debt-ring"[^>]*0% 75%.*75% 100%/);
  assert.match(december, /class="installment-legend debt-legend".*Marka A<b>₺15.000.*Marka B<b>₺5.000/);
  const january = home(state, "2027-01");
  assert.doesNotMatch(january, /Marka B/);
  assert.match(january, /class="bank-debt-ring".*₺15.000/);
});

test("the overview charts all expense categories once and payments sit beside their records", () => {
  const state = budget();
  state.entries.push(
    { id: "rent", kind: "fixed", title: "Ev kirası", category: "Kira", month: november.month, amount: 2000 },
    { id: "bill", kind: "fixed", title: "Elektrik", category: "Fatura", month: november.month, amount: 250 },
    { id: "loan", kind: "loan", title: "İhtiyaç", bank: "QNB", month: november.month, amount: 2000, monthly: 500 },
  );
  importStatement(state, [november], 1000);
  const summary = home(state, "2026-11");
  const banks = banking(state, "2026-11");
  const recordView = records(state, "2026-11");
  assert.match(summary, /Gider dağılımı.*Bu ayın taksit dağılımı/);
  assert.equal([...summary.matchAll(/class="bank-debt-ring"/g)].length, 2);
  assert.doesNotMatch(summary, /class="installment-bars"/);
  assert.match(banks, /Kalan taksitler/);
  assert.match(summary, /class="bank-debt-ring"[^>]*.*₺38/);
  assert.match(summary, /Kira<b>₺20.*QNB<b>₺10.*Banka kredileri<b>₺5.*Fatura<b>₺3/);
  assert.doesNotMatch(summary, /data-card-payment|data-payment=/);
  assert.match(banks, /class="bank-card".*data-card-payment="qnb"/);
  assert.match(banks, /data-payment="loan:2026-11"/);
  assert.match(recordView, /<h2>Kira<\/h2>.*Ev kirası/);
  assert.doesNotMatch(recordView, /data-payment="rent:2026-11"/);
});

test("rent is automatically marked paid from the fifth in device-local time", () => {
  const state = budget();
  state.entries.push({ id: "rent", kind: "fixed", title: "Ev kirası", category: "Kira",
    month: "2026-11", amount: 2000 });
  const before = period(state, "2026-12", new Date(2026, 11, 4, 23, 59));
  const dueDay = period(state, "2026-12", new Date(2026, 11, 5, 0, 0));
  assert.equal(before.outgoing[0].paid, false);
  assert.equal(before.pending, 2000);
  assert.equal(dueDay.outgoing[0].paid, true);
  assert.equal(dueDay.pending, 0);
  assert.equal(period(state, "2027-01", new Date(2026, 11, 5)).outgoing[0].paid, false);
  assert.deepEqual(state.payments, []);
});

test("records list rent once and infer income and expense status without approval", () => {
  const state = budget();
  state.entries.push(
    { id: "rent", kind: "fixed", title: "Ev kirası", category: "Kira", month: "2026-11", amount: 2000 },
    { id: "income", kind: "income", title: "Ek gelir", payDay: 31, month: "2026-11", amount: 3000 },
    { id: "expense", kind: "expense", title: "Market fişi", month: "2027-02", amount: 1200 },
  );
  const before = period(state, "2027-02", new Date(2027, 1, 27));
  const after = period(state, "2027-02", new Date(2027, 1, 28));
  assert.equal(before.income[0].paid, false);
  assert.equal(after.income[0].paid, true);
  assert.equal(before.outgoing.find(row => row.id === "expense").paid, true);
  assert.equal(before.plannedOut, 3200);
  const html = records(state, "2027-02");
  assert.equal([...html.matchAll(/Ev kirası/g)].length, 1);
  assert.doesNotMatch(html, /type="checkbox"|Gelir onayları|Gider ödemeleri/);
});

test("dated card purchases after closing move to the next month's forecast until its statement arrives", () => {
  const state = budget();
  state.entries[0].closingDay = 20;
  const december = "2026-12";
  const january = "2027-01";
  const info = parseStatement("Hesap kesim tarihi: 18 Aralık 2026");
  assert.equal(info.closingDate, "2026-12-18");
  assert.equal(info.month, december);
  applyChange(state, "entries", { entries: [], import: true, statement: {
    card: card.id, month: december, paid: 0, total: 3000,
    closingDate: info.closingDate, sourceDigest: "cccccccccccccccc",
  } });
  applyChange(state, "entries", { entries: [{
    id: "manual", kind: "expense", title: "Yeni harcama", card: card.id, month: december,
    amount: 2000, purchaseDate: "2026-12-19",
  }] });
  assert.equal(state.entries.at(-1).month, january);
  assert.equal(period(state, december).plannedOut, 3000);
  assert.equal(period(state, january).plannedOut, 2000);
  assert.equal(cardBalance(state, card.id, january).newDue, 0);
  assert.match(bankStatement(state, card, january), /Eklenen kart harcamaları.*Yeni harcama/);

  importStatement(state, [{ ...januaryRow(), amount: 2000 }]);
  assert.equal(period(state, january).plannedOut, 5000);
  assert.equal(period(state, january).outgoing.filter(row => row.id === "manual").length, 0);

  function januaryRow() {
    return { id: "qnb-dddddddddddddddd-0", kind: "expense", title: "Ekstre harcaması", card: card.id, month: january };
  }
});

test("similar merchant names and equal amounts collapse three statement copies", () => {
  const copies = [
    { ...november, title: "ANADOLU ELEKTRONİK MAĞAZASI", sourceTitle: "ANADOLU ELEKTRONİK MAĞAZASI" },
    { ...december, title: "ANADOLU ELEKTRONİK MAĞAZA", sourceTitle: "ANADOLU ELEKTRONİK MAĞAZA",
      sourceDate: "09.08.2026", amount: november.amount },
    { ...january, title: "ANADOLU ELEKTRONIK MAGAZA IST", sourceTitle: "ANADOLU ELEKTRONIK MAGAZA IST" },
  ];
  const imported = budget();
  copies.forEach(row => importStatement(imported, [row]));
  const legacy = budget();
  legacy.entries.push(...structuredClone(copies));
  reconcileInstallments(legacy);
  for (const state of [imported, legacy]) {
    assert.equal(state.entries.filter(row => row.kind === "installment").length, 1);
    assert.deepEqual(installments(state, "2027-01").map(row => [row.step, row.amount]), [[6, 1000]]);
    assert.equal(installments(state, "2027-02").length, 0);
  }
});

test("similar names cannot merge charges with different amounts or two rows in one statement", () => {
  const first = { ...november, title: "ANADOLU ELEKTRONİK MAĞAZASI", sourceTitle: "ANADOLU ELEKTRONİK MAĞAZASI" };
  const second = { ...december, title: "ANADOLU ELEKTRONİK MAĞAZA", sourceTitle: "ANADOLU ELEKTRONİK MAĞAZA" };
  const differentAmounts = budget();
  importStatement(differentAmounts, [first]);
  importStatement(differentAmounts, [second]);
  reconcileInstallments(differentAmounts);
  assert.equal(installments(differentAmounts, "2027-01").length, 2);

  const sameStatement = budget();
  const anotherPurchase = { ...first, id: first.id.replace(/0$/, "1"), title: second.title, sourceTitle: second.sourceTitle };
  importStatement(sameStatement, [first, anotherPurchase]);
  reconcileInstallments(sameStatement);
  assert.equal(installments(sameStatement, "2026-12").length, 2);
});

test("imported payment history does not reduce the opening card balance twice", () => {
  const state = budget();
  state.entries[0].amount = 3_000_000;
  const month = november.month;
  const currentDebt = () => remaining(state, state.entries[0], month);
  const statement = () => cardBalance(state, card.id, month);
  importStatement(state, [november], 4_000_000, 1_500_000);
  assert.equal(currentDebt(), 3_000_000);
  assert.equal(statement().closing, 2_500_000);

  applyChange(state, "card-payment", { card: card.id, month, paid: 2_000_000 });
  assert.equal(currentDebt(), 2_500_000);
  assert.equal(statement().closing, 2_000_000);
  importStatement(state, [november], 4_000_000, 1_500_000);
  assert.equal(currentDebt(), 2_500_000);
  assert.equal(statement().closing, 2_000_000);

  applyChange(state, "entries", { entries: [{ ...state.entries[0], amount: 2_500_000 }] });
  assert.equal(currentDebt(), 2_500_000);
  applyChange(state, "card-payment", { card: card.id, month, paid: 2_100_000 });
  assert.equal(currentDebt(), 2_400_000);
});

test("legacy statement payments become history and correcting new payments reverses the balance change", () => {
  const state = budget();
  state.entries[0].amount = 3_000_000;
  const month = november.month;
  state.cardMonths.push({ card: card.id, month, total: 4_000_000, paid: 1_500_000 });
  const currentDebt = () => remaining(state, state.entries[0], month);
  assert.equal(currentDebt(), 3_000_000);
  applyChange(state, "card-payment", { card: card.id, month, paid: 2_000_000 });
  assert.equal(currentDebt(), 2_500_000);
  applyChange(state, "card-payment", { card: card.id, month, paid: 1_500_000 });
  assert.equal(currentDebt(), 3_000_000);
});

test("statement parser reads inline and wrapped installment ratios without borrowing transaction dates", () => {
  const result = parseStatement([
    "Yapı Kredi",
    "05/12/2026 MAGAZA A (2 / 3) 1.500,00",
    "06/12/2026 MAGAZA B 1.750,00 5/6 TAKSİT",
    "07/12/2026 MAGAZA C 2.000,00",
    "(2/3)",
    "08/12/2026 MAGAZA D",
    "1.250,00 3/3",
    "09/12/2026 NORMAL HARCAMA 100,00",
    "10/12/2026 DIGER HARCAMA 200,00",
    "\f",
    "2/3",
  ].join("\n"));
  assert.equal(result.bank, "Yapı Kredi");
  assert.deepEqual(result.rows.map(({ title, index, total }) => [title, index, total]), [
    ["MAGAZA A", 2, 3], ["MAGAZA B", 5, 6], ["MAGAZA C", 2, 3], ["MAGAZA D", 3, 3],
    ["NORMAL HARCAMA", 1, 1], ["DIGER HARCAMA", 1, 1],
  ]);
});

test("reimport upgrades a previously missed installment and handles shifted PDF rows", () => {
  const state = budget();
  const base = { ...november, kind: "expense", index: 1, months: 1 };
  const other = { ...base, id: base.id.replace(/0$/, "1"), title: "Market", sourceTitle: "Market", amount: 700 };
  importStatement(state, [{ ...base, title: "Mağaza (2/3)", sourceTitle: "Mağaza (2/3)" }, other]);
  const fixed = { ...november, index: 2, months: 3 };
  const recovered = { ...base, id: other.id, title: "Telefon", sourceTitle: "Telefon", amount: 500 };
  const shifted = { ...other, id: other.id.replace(/1$/, "2") };
  importStatement(state, [fixed, recovered, shifted]);
  importStatement(state, [fixed, recovered, shifted]);
  assert.deepEqual(state.entries.slice(1).map(row => [row.title, row.kind]), [
    ["Mağaza", "installment"], ["Market", "expense"], ["Telefon", "expense"],
  ]);
  assert.deepEqual(installments(state, "2026-12").map(row => row.step), [3]);
});

test("deleting a statement removes only its card and month and preserves installments in other statements", () => {
  const state = budget();
  const manual = { id: "manual", kind: "expense", title: "Manuel", card: card.id, month: november.month,
    amount: 2000, purchaseDate: "2026-11-02" };
  state.entries.push(manual);
  importStatement(state, [november, { ...november, id: november.id.replace(/0$/, "1"),
    kind: "expense", title: "Market", sourceTitle: "Market" }], 5000, 2000);
  importStatement(state, [december], 3000, 0);
  assert.match(bankStatement(state, card, november.month), /data-action="delete-statement"/);
  applyChange(state, "delete-statement", { card: card.id, month: november.month });
  applyChange(state, "delete-statement", { card: card.id, month: november.month });
  assert.deepEqual(state.cardMonths.map(row => row.month), [december.month]);
  assert.deepEqual(state.entries.map(row => row.id), [card.id, manual.id, november.id]);
  assert.equal(installments(state, december.month)[0].step, 5);
  assert.equal(installments(state, "2027-01")[0].step, 6);
  assert.doesNotMatch(bankStatement(state, card, november.month), /data-action="delete-statement"/);
});

test("World statement rows use the installment amount column and the descriptive installment ratio", () => {
  const text = [
    "YapıKredi WORLD Gold",
    "İşlem Tarihi İşlemler Tutar(TL) Kalan Tutar/Taksit Puan",
    "20 Haziran 2026 MAĞAZA A ANKARA TR 334,17",
    "2.004,99 TL’lik işlemin 6 / 6 taksidi",
    "08 Ağustos 2026 MAĞAZA B ANKARA TR 533,33 1.066,66 / 2",
    "3.199,96 TL'lik işlemin 4 / 6 taksidi",
    "14 Kasım 2026 MAĞAZA C 499,66 999,34 / 2 150",
    "1.499,00 TL'lik işlemin 1 / 3 taksidi",
    "22 Kasım 2026 MAĞAZA D 3.499,91 TL'lik işlemin 1 / 3 taksidi 1.166,63 2.333,28 / 2 70",
    "23 Kasım 2026 NORMAL İŞLEM 250,00",
  ].join("\n");
  const { bank, rows } = parseStatement(text);
  assert.equal(bank, "Yapı Kredi");
  assert.deepEqual(rows.map(({ amount, index, total }) => [amount, index, total]), [
    [33417, 6, 6], [53333, 4, 6], [49966, 1, 3], [116663, 1, 3], [25000, 1, 1],
  ]);
  assert.equal(parseStatement("07/12/2026 MAĞAZA 321,45 2/3").rows[0].total, 3);
});
