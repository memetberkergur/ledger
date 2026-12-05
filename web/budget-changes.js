import { isDebt, shift } from "./model.js?v=1.0.0";

const validMonth = month => /^20\d{2}-(0[1-9]|1[0-2])$/.test(month);
const validCents = amount => Number.isSafeInteger(amount) && amount >= 0 && amount <= 10 ** 12;

function setPayment(budget, id, paid) {
  const payments = new Set(budget.payments);
  if (paid) payments.add(id);
  else payments.delete(id);
  budget.payments = [...payments];
}

function setCardMonth(budget, data) {
  if (!validMonth(data.month) || !validCents(data.paid) ||
      (data.total != null && !validCents(data.total))) {
    throw new Error("Ekstre ayı veya ödeme tutarı geçersiz.");
  }
  const entry = budget.cardMonths.find(row => row.card === data.card && row.month === data.month);
  if (entry) {
    entry.total = data.total ?? entry.total;
    entry.paid = data.paid;
  } else {
    budget.cardMonths.push({ card: data.card, month: data.month, total: data.total ?? null, paid: data.paid });
  }
  if (data.sourceDigest) {
    const target = entry || budget.cardMonths[budget.cardMonths.length - 1];
    target.sourceDigest = data.sourceDigest;
  }
}

function checkEntry(row) {
  if (!row.title?.trim() || !validMonth(row.month) || !validCents(row.amount) ||
      (!row.amount && row.kind !== "card")) {
    throw new Error("Kayıt adı, ayı veya tutarı geçersiz.");
  }
  if (isDebt(row.kind) && (!validCents(row.monthly) || !row.monthly)) {
    throw new Error("Sıfırdan büyük bir aylık ödeme girin.");
  }
  if (row.kind === "installment" && !(row.index >= 1 && row.index <= row.months && row.months <= 120)) {
    throw new Error("Taksit sırası toplam taksiti aşamaz.");
  }
  row.title = row.title.trim();
}

function planKey(row) {
  if (row.kind !== "installment" || !row.sourceDate || !row.sourceTitle) return "";
  return JSON.stringify([row.card, row.sourceDate, row.sourceTitle, row.months, row.amount,
    shift(row.month, 1 - row.index)]);
}

function importRows(budget, rows) {
  const existing = new Map(budget.entries.map(row => [row.id, row]));
  const plans = new Map();
  for (const row of budget.entries) {
    const key = planKey(row);
    if (!key) continue;
    if (!plans.has(key)) plans.set(key, []);
    plans.get(key).push(row);
  }
  const matched = new Set(rows.filter(row => existing.has(row.id)).map(row => row.id));
  for (const row of rows) {
    const exact = existing.get(row.id);
    const samePlan = planKey(row) && exact && planKey(exact) === planKey(row);
    if (exact && !(exact.statementMonths || [exact.month]).includes(row.month) && !samePlan) {
      throw new Error("Bu PDF daha önce farklı bir ekstre ayına kaydedildi.");
    }
    const prior = exact || plans.get(planKey(row))?.find(item => !matched.has(item.id));
    if (!prior) {
      budget.entries.push({ ...row, statementMonths: [row.month] });
      continue;
    }
    matched.add(prior.id);
    prior.statementMonths = [...new Set([...(prior.statementMonths || [prior.month]), row.month])].sort();
    if (row.month < prior.month) {
      prior.month = row.month;
      prior.index = row.index;
    }
  }
}

function reassignStatement(budget, statement) {
  if (!statement.sourceDigest) return;
  const marker = "-" + statement.sourceDigest + "-";
  const from = new Set();
  budget.entries = budget.entries.filter(row => {
    const recorded = row.statementMonths || [row.month];
    if (!row.card || row.card === statement.card || !row.id.includes(marker) ||
        !recorded.includes(statement.month)) return true;
    from.add(row.card);
    setPayment(budget, row.id + ":" + statement.month, false);
    const kept = recorded.filter(month => month !== statement.month).sort();
    if (!kept.length) return false;
    row.statementMonths = kept;
    while (row.month < kept[0]) {
      row.month = shift(row.month, 1);
      row.index++;
    }
    return true;
  });
  budget.cardMonths = budget.cardMonths.filter(month =>
    !from.has(month.card) || month.month !== statement.month ||
    (month.sourceDigest && month.sourceDigest !== statement.sourceDigest) ||
    (!month.sourceDigest && month.total !== statement.total));
}

function saveEntries(budget, data) {
  data.entries.forEach(checkEntry);
  if (data.import) {
    reassignStatement(budget, data.statement);
    importRows(budget, data.entries);
    setCardMonth(budget, data.statement);
    return;
  }
  for (const row of data.entries) {
    const index = budget.entries.findIndex(item => item.id === row.id);
    if (index < 0) budget.entries.push(row);
    else budget.entries[index] = row;
  }
}

const changes = {
  profile(budget, data) {
    if (!validCents(data.target)) throw new Error("Birikim hedefi geçersiz.");
    budget.profile = { name: data.name.trim(), target: data.target };
  },
  entries: saveEntries,
  payment: (budget, data) => setPayment(budget, data.id, data.paid),
  "card-payment": setCardMonth,
  delete(budget, { id }) {
    budget.entries = budget.entries.filter(row => row.id !== id);
    budget.payments = budget.payments.filter(key => !key.startsWith(id + ":"));
    budget.cardMonths = budget.cardMonths.filter(row => row.card !== id);
  },
};

export function applyChange(budget, action, data) {
  changes[action](budget, data);
}
