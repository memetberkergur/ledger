import { installmentAmount, postedMonths } from "./installments.js?v=1.0.2";

export const kinds = {
  salary: "Maaş", income: "Ek gelir", fixed: "Sabit gider", expense: "Tek seferlik gider",
  card: "Kredi kartı", installment: "Taksitli harcama", loan: "Banka kredisi",
  owed: "Alınan şahsi borç", lent: "Verilen şahsi borç",
};
export const banks = ["QNB", "Garanti BBVA", "Ziraat Bankası", "Enpara", "İş Bankası",
  "Akbank", "Yapı Kredi", "VakıfBank", "Halkbank", "Diğer"];
export const categories = ["Kira", "Fatura", "Market", "Ulaşım", "Yeme içme",
  "Sağlık", "Eğitim", "Alışveriş", "Diğer giderler"];

const tl = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" });
const months = new Intl.DateTimeFormat("tr-TR", { month: "long", year: "numeric" });
export const money = cents => tl.format(cents / 100);
export const monthLabel = month => months.format(new Date(month + "-01T12:00:00"));
function dayInMonth(month, day) {
  const [year, number] = month.split("-").map(Number);
  return Math.min(day, new Date(year, number, 0).getDate());
}

export function closingDateLabel(month, day) {
  return dayInMonth(month, day) + " " + monthLabel(month);
}
export const currentMonth = () => new Date().toLocaleDateString("sv-SE").slice(0, 7);
const serial = month => Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 1;
export function shift(month, offset) {
  const value = serial(month) + offset;
  return String(Math.floor(value / 12)) + "-" + String(value % 12 + 1).padStart(2, "0");
}
export function cardChargeMonth(card, date, statement) {
  const month = date.slice(0, 7);
  const closing = statement?.closingDate || (card.closingDay &&
    month + "-" + String(dayInMonth(month, card.closingDay)).padStart(2, "0"));
  const alreadyImported = statement?.total != null || Boolean(statement?.sourceDigest);
  return (closing ? date > closing : alreadyImported) ? shift(month, 1) : month;
}

export const isDebt = kind => ["loan", "owed", "lent"].includes(kind);
export const toCents = value => Math.round(Number(String(value).replace(",", ".")) * 100);
export const id = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),
  byte => byte.toString(16).padStart(2, "0")).join("");

function amountFor(entry, elapsed, month) {
  if (elapsed < 0 || entry.kind === "card") return 0;
  if (isDebt(entry.kind)) {
    return Math.max(0, Math.min(entry.monthly, entry.amount - elapsed * entry.monthly));
  }
  if (entry.kind === "installment") {
    return entry.index + elapsed <= entry.months ? installmentAmount(entry, month) : 0;
  }
  if (entry.kind === "expense") return elapsed === 0 ? entry.amount : 0;
  return !entry.months || elapsed < entry.months ? entry.amount : 0;
}

export const isRent = row => !row.card && row.category === "Kira" && ["fixed", "expense"].includes(row.kind);

const isIncome = row => row.kind === "salary" || row.kind === "income";
export const incomePayDay = row => row.payDay || row.reminderDay || 1;

function paymentRecorded(entry, month, date, marked) {
  if (isRent(entry)) return date >= month + "-05";
  if (isIncome(entry)) return date >= month + "-" + String(dayInMonth(month, incomePayDay(entry))).padStart(2, "0");
  if (!entry.card && entry.kind === "expense") return true;
  if (!entry.card && ["fixed", "installment"].includes(entry.kind)) return date.slice(0, 7) >= month;
  return marked;
}

export function period(state, month, today = new Date()) {
  const date = today.toLocaleDateString("sv-SE");
  const ticks = new Set(state.payments);
  const cards = new Set(state.entries.filter(entry => entry.kind === "card").map(entry => entry.id));
  const rows = state.entries.filter(entry => !entry.card || cards.has(entry.card)).map(entry => {
    const elapsed = serial(month) - serial(entry.month);
    const key = entry.id + ":" + month;
    return {
      ...entry, key, paid: paymentRecorded(entry, month, date, ticks.has(key)),
      amount: amountFor(entry, elapsed, month), originalAmount: entry.amount,
      step: entry.index + elapsed, elapsed,
    };
  }).filter(row => row.amount);
  const income = rows.filter(isIncome);
  const incoming = rows.filter(row => row.kind === "lent");
  const balances = [...cards].map(card => cardBalance(state, card, month));
  const importedStatements = new Set(balances.filter(item => item.importedStatement).map(item => item.card));
  const projectedCharge = row => row.card && (row.purchaseDate ||
    (row.kind === "installment" && !postedMonths(row).includes(month)));
  const outgoing = rows.filter(row => !["salary", "income", "lent"].includes(row.kind) &&
    !(importedStatements.has(row.card) && projectedCharge(row)));
  const sum = items => items.reduce((total, item) => total + item.amount, 0);
  const plannedIn = sum(income) + sum(incoming);
  const outsideCards = outgoing.filter(row => !row.card);
  const projected = outgoing.filter(projectedCharge);
  const statementTotal = balances.reduce((sum, item) => sum + (item.hasStatement ? item.due : 0), 0);
  const plannedOut = sum(outsideCards) + sum(projected) + statementTotal;
  return { outgoing, incoming, income, balances, plannedIn, plannedOut, statementTotal,
    pending: sum(outsideCards.filter(row => !row.paid)) + balances.reduce((sum, item) => sum + item.closing, 0),
    net: plannedIn - plannedOut };
}

export function statementRows(outgoing, cardId, month) {
  return outgoing.filter(row => row.card === cardId && !row.purchaseDate &&
    (row.kind !== "installment" || postedMonths(row).includes(month)));
}

export function cardBalance(state, card, until) {
  const linked = state.entries.filter(row => row.card === card);
  const metadata = new Map((state.cardMonths || []).filter(row => row.card === card)
    .map(row => [row.month, row]));
  const ticks = new Set(state.payments);
  const first = [until, ...metadata.keys(), ...linked.map(row => row.month)].sort()[0];
  let current = { card, opening: 0, newDue: 0, due: 0, paid: 0, closing: 0, pastDue: 0,
    hasStatement: false, importedStatement: false };
  for (let month = first; month <= until; month = shift(month, 1)) {
    const rows = statementRows(linked, card, month).map(row => ({
      amount: amountFor(row, serial(month) - serial(row.month), month),
      paid: ticks.has(row.id + ":" + month),
    })).filter(row => row.amount);
    const detail = metadata.get(month);
    const importedStatement = detail?.total != null || Boolean(detail?.sourceDigest);
    const charges = rows.reduce((sum, row) => sum + row.amount, 0);
    const opening = current.closing;
    const due = detail?.total == null ? opening + charges : detail.total;
    const newDue = Math.max(0, due - opening);
    const marked = rows.reduce((sum, row) => sum + (row.paid ? row.amount : 0), 0);
    const paid = detail?.paid ?? marked;
    current = { card, opening, newDue, due, paid, closing: Math.max(0, due - paid),
      pastDue: Math.max(0, Math.min(opening, due) - paid),
      hasStatement: rows.length > 0 || importedStatement, importedStatement };
  }
  return current;
}

export function remaining(state, entry, until = currentMonth()) {
  if (entry.kind === "card") {
    const paid = (state.cardMonths || []).reduce((total, statement) =>
      statement.card === entry.id && statement.month <= until ? total + (statement.balancePayment || 0) : total, 0);
    return Math.max(0, entry.amount - paid);
  }
  const paid = state.payments.reduce((total, key) => {
    const [record, month] = key.split(":");
    return record === entry.id && month <= until
      ? total + amountFor(entry, serial(month) - serial(entry.month), month) : total;
  }, 0);
  return Math.max(0, entry.amount - paid);
}

export function duration(row) {
  if (row.kind === "expense") return "";
  if (row.kind === "installment") {
    const left = row.months - row.step;
    return row.step + "/" + row.months + " taksit · " + (left ? left + " ay daha" : "Son taksit");
  }
  const total = isDebt(row.kind) ? Math.ceil(row.originalAmount / row.monthly) : row.months;
  if (!total) return "Her ay · Süresiz";
  const left = total - row.elapsed - 1;
  return left ? "Bu aydan sonra " + left + " ay · Son ay " + monthLabel(shift(row.month, total - 1))
    : "Son ay · " + monthLabel(shift(row.month, total - 1));
}

export function savings(state, until) {
  const closedMonths = state.closedMonths || {};
  const total = Object.entries(closedMonths).reduce((sum, [month, closing]) =>
    month <= until ? sum + closing.net : sum, 0);
  return { total, closing: closedMonths[until] };
}
export function savingMonth(state, month) {
  const { total, closing } = savings(state, month);
  const plan = closing?.income === undefined ? period(state, month) : null;
  return {
    total, closing,
    income: closing?.income ?? plan.plannedIn,
    expenses: closing?.expenses ?? plan.plannedOut,
    net: closing?.net ?? plan.net,
  };
}
