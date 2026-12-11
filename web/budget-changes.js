import { statementMerchant } from "./statement-parser.js?v=1.0.2";
import { cardChargeMonth, currentMonth, isDebt, period, shift } from "./model.js?v=1.0.2";

import { installmentAmount, mergeInstallment, planCycle, planKey, postedMonths, reconcileInstallments, similarMerchant, statementSource } from "./installments.js?v=1.0.2";

const validMonth = month => /^20\d{2}-(0[1-9]|1[0-2])$/.test(month);
const validCents = amount => Number.isSafeInteger(amount) && amount >= 0 && amount <= 10 ** 12;

function setPayment(budget, id, paid) {
  const payments = new Set(budget.payments);
  if (paid) payments.add(id);
  else payments.delete(id);
  budget.payments = [...payments];
}

function validDate(value) {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function assignCardChargeMonth(budget, row) {
  if (row.kind !== "expense" || !row.card || !row.purchaseDate) return;
  if (!validDate(row.purchaseDate)) throw new Error("İşlem tarihi geçersiz.");
  const card = budget.entries.find(item => item.kind === "card" && item.id === row.card);
  if (!card) throw new Error("Bağlı kredi kartı bulunamadı.");
  const statement = (budget.cardMonths || []).find(item => item.card === row.card && item.month === row.purchaseDate.slice(0, 7));
  row.month = cardChargeMonth(card, row.purchaseDate, statement);
}

function setCardMonth(budget, data, importing = false) {
  if (!validMonth(data.month) || !validCents(data.paid) ||
      (data.total != null && !validCents(data.total))) {
    throw new Error("Ekstre ayı veya ödeme tutarı geçersiz.");
  }
  let target = budget.cardMonths.find(row => row.card === data.card && row.month === data.month);
  if (!target) {
    target = { card: data.card, month: data.month, total: null, paid: 0 };
    budget.cardMonths.push(target);
  }
  target.total = data.total ?? target.total;
  const balancePayment = target.balancePayment ?? 0;
  const historicalPaid = target.historicalPaid ?? (target.paid || 0);
  if (importing) {
    // A PDF reports payment history. Preserve any later payment already recorded in Ledger.
    target.paid = balancePayment ? Math.max(target.paid, data.paid) : data.paid;
    target.historicalPaid = target.paid - balancePayment;
  } else {
    target.paid = data.paid;
    target.historicalPaid = historicalPaid;
    target.balancePayment = Math.max(0, data.paid - historicalPaid);
  }
  if (data.sourceDigest) {
    target.sourceDigest = data.sourceDigest;
    if (validDate(data.closingDate) && data.closingDate.slice(0, 7) === data.month) {
      target.closingDate = data.closingDate;
    }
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

function sameStatementLine(left, right) {
  return left.sourceDate === right.sourceDate && statementMerchant(left.sourceTitle || left.title) ===
    statementMerchant(right.sourceTitle || right.title);
}

function importRows(budget, rows, sourceDigest) {
  if (!rows.length) return;
  const existing = new Map(budget.entries.map(row => [row.id, row]));
  const plans = new Map();
  for (const row of budget.entries) {
    const key = planCycle(row);
    if (!key) continue;
    if (!plans.has(key)) plans.set(key, []);
    plans.get(key).push(row);
  }
  const matched = new Set();
  const pairs = new Map();
  for (const row of rows) {
    const exact = existing.get(row.id);
    if (!exact || (sourceDigest && !sameStatementLine(exact, row))) continue;
    pairs.set(row.id, exact);
    matched.add(exact.id);
  }
  if (sourceDigest) {
    const previous = budget.entries.filter(row => row.card === rows[0]?.card &&
      statementSource(row, rows[0].month) === sourceDigest);
    for (const row of rows) {
      if (pairs.has(row.id)) continue;
      const prior = previous.find(item => !matched.has(item.id) && sameStatementLine(item, row) &&
        installmentAmount(item, row.month) === row.amount);
      if (!prior) continue;
      pairs.set(row.id, prior);
      matched.add(prior.id);
    }
  }
  for (const match of ["name-and-amount", "name", "similar-name"]) {
    for (const row of rows) {
      if (pairs.has(row.id)) continue;
      const candidates = (plans.get(planCycle(row)) || []).filter(item => {
        if (matched.has(item.id)) return false;
        const sameAmount = installmentAmount(item, row.month) === row.amount;
        if (match === "similar-name") return sameAmount && similarMerchant(item, row);
        return planKey(item) === planKey(row) && (match === "name" || sameAmount);
      });
      const candidate = match === "similar-name" && candidates.length !== 1 ? undefined : candidates[0];
      if (!candidate) continue;
      matched.add(candidate.id);
      pairs.set(row.id, candidate);
    }
  }

  const reservedIds = new Set([...existing.keys(), ...rows.map(row => row.id)]);
  for (const row of rows) {
    const prior = pairs.get(row.id);
    if (prior && !postedMonths(prior).includes(row.month) && prior.id === row.id &&
        (!planKey(row) || planKey(prior) !== planKey(row))) {
      throw new Error("Bu PDF daha önce farklı bir ekstre ayına kaydedildi.");
    }
    if (!prior) {
      let id = row.id;
      if (existing.has(id)) {
        // A newly recognized row can shift the old PDF's imported row indices.
        const prefix = id.slice(0, id.lastIndexOf("-") + 1);
        let index = 1_000_000;
        while (reservedIds.has(prefix + index)) index++;
        id = prefix + index;
        reservedIds.add(id);
      }
      budget.entries.push({ ...row, id, statementMonths: [row.month] });
    } else if (row.kind === "installment" && prior.kind === "expense") {
      const title = prior.title === prior.sourceTitle ? row.title : prior.title;
      Object.assign(prior, { kind: row.kind, index: row.index, months: row.months, title, sourceTitle: row.sourceTitle });
    } else if (planKey(row)) {
      mergeInstallment(prior, row);
    }
  }
}

function detachStatementRow(budget, row, month) {
  const recorded = postedMonths(row);
  setPayment(budget, row.id + ":" + month, false);
  const kept = recorded.filter(period => period !== month).sort();
  if (!kept.length) return false;
  const amount = installmentAmount(row, kept[0]);
  row.statementMonths = kept;
  delete row.installmentAmounts?.[month];
  delete row.statementSources?.[month];
  row.amount = amount;
  while (row.month < kept[0]) {
    row.month = shift(row.month, 1);
    row.index++;
  }
  return true;
}

function deleteStatement(budget, { card, month }) {
  const statement = budget.cardMonths.find(item => item.card === card && item.month === month);
  if (!statement || (statement.total == null && !statement.sourceDigest)) return;
  budget.entries = budget.entries.filter(row => {
    if (row.card !== card || !postedMonths(row).includes(month) || (!row.statementMonths && !row.sourceDate)) return true;
    return detachStatementRow(budget, row, month);
  });
  budget.cardMonths = budget.cardMonths.filter(item => item !== statement);
}

function reassignStatement(budget, statement) {
  if (!statement.sourceDigest) return;
  const from = new Set();
  budget.entries = budget.entries.filter(row => {
    const recorded = postedMonths(row);
    if (!row.card || row.card === statement.card || statementSource(row, statement.month) !== statement.sourceDigest ||
        !recorded.includes(statement.month)) return true;
    from.add(row.card);
    return detachStatementRow(budget, row, statement.month);
  });
  budget.cardMonths = budget.cardMonths.filter(month =>
    !from.has(month.card) || month.month !== statement.month ||
    (month.sourceDigest && month.sourceDigest !== statement.sourceDigest) ||
    (!month.sourceDigest && month.total !== statement.total));
}

function saveEntries(budget, data) {
  for (const row of data.entries) {
    if (!data.import) assignCardChargeMonth(budget, row);
    checkEntry(row);
  }
  if (data.import) {
    reassignStatement(budget, data.statement);
    importRows(budget, data.entries, data.statement.sourceDigest);
    setCardMonth(budget, data.statement, true);
    reconcileInstallments(budget);
    return;
  }
  for (const row of data.entries) {
    const index = budget.entries.findIndex(item => item.id === row.id);
    if (index < 0) {
      budget.entries.push(row);
      continue;
    }
    const previous = budget.entries[index];
    if (row.kind === "card" && (previous.amount !== row.amount || previous.month !== row.month)) {
      for (const statement of budget.cardMonths) {
        if (statement.card !== row.id) continue;
        statement.historicalPaid = statement.paid || 0;
        statement.balancePayment = 0;
      }
    }
    budget.entries[index] = row;
  }
}

function closeMonth(budget, { month }) {
  if (!validMonth(month) || month > currentMonth()) throw new Error("Gelecek ay henüz kapatılamaz.");
  const closedMonths = budget.closedMonths ??= {};
  if (!Object.hasOwn(closedMonths, month)) {
    const { plannedIn, plannedOut, net } = period(budget, month);
    closedMonths[month] = { income: plannedIn, expenses: plannedOut, net };
  }
}

const changes = {
  "close-month": closeMonth,
  "reopen-month"(budget, { month }) {
    if (validMonth(month)) delete budget.closedMonths?.[month];
  },
  profile(budget, data) {
    if (!validCents(data.target)) throw new Error("Birikim hedefi geçersiz.");
    budget.profile = { name: data.name.trim(), target: data.target };
  },
  entries: saveEntries,
  payment: (budget, data) => setPayment(budget, data.id, data.paid),
  "card-payment": setCardMonth,
  "delete-statement": deleteStatement,
  delete(budget, { id }) {
    budget.entries = budget.entries.filter(row => row.id !== id);
    budget.payments = budget.payments.filter(key => !key.startsWith(id + ":"));
    budget.cardMonths = budget.cardMonths.filter(row => row.card !== id);
  },
};

export function applyChange(budget, action, data) {
  changes[action](budget, data);
}
