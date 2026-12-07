const TURKISH_MONTHS = "ocak şubat mart nisan mayıs haziran temmuz ağustos eylül ekim kasım aralık".split(" ");

function purchaseDay(value) {
  const [day, month] = value.trim().toLocaleLowerCase("tr").split(/[./\s]+/);
  const number = TURKISH_MONTHS.includes(month) ? TURKISH_MONTHS.indexOf(month) + 1 : Number(month);
  return number >= 1 && number <= 12 && Number(day) >= 1 && Number(day) <= 31
    ? [Number(day), number] : value;
}

export function planCycle(row) {
  if (row.kind !== "installment" || !row.card || !row.sourceTitle) return "";
  const [year, month] = row.month.split("-").map(Number);
  const first = year * 12 + month - row.index;
  return JSON.stringify([row.card, row.months, first]);
}

function planAnchor(row) {
  const cycle = planCycle(row);
  return cycle && JSON.stringify([cycle, row.sourceDate ? purchaseDay(row.sourceDate) : null]);
}

const unreadable = /[\u0000-\u0008\u000e-\u001f\u007f-\u009f\uE000-\uF8FF\uFFFD□▯☒]/gu;

function merchantKey(name) {
  return name.toLocaleLowerCase("tr").normalize("NFKD")
    .replace(unreadable, "*").replace(/ı/g, "i").replace(/[^\p{Letter}\p{Number}*]/gu, "");
}

export function planKey(row) {
  const anchor = planAnchor(row);
  return anchor && anchor + merchantKey(row.sourceTitle);
}

function matchesDamagedMerchant(left, right) {
  const a = [...merchantKey(left)];
  const b = [...merchantKey(right)];
  if (a.length !== b.length || a.length < 5) return false;
  let missing = 0;
  for (const [index, letter] of a.entries()) {
    if (letter === b[index]) continue;
    if (letter !== "*" && b[index] !== "*") return false;
    missing++;
  }
  return missing === 1;
}

function nameTrigrams(name) {
  const words = name.toLocaleLowerCase("tr").normalize("NFKD").replace(/\p{Mark}/gu, "")
    .replace(/ı/g, "i").match(/[\p{Letter}\p{Number}]+/gu) || [];
  const counts = new Map();
  for (const word of words) {
    const padded = "^" + word + "$";
    for (let index = 0; index + 2 < padded.length; index++) {
      const part = padded.slice(index, index + 3);
      counts.set(part, (counts.get(part) || 0) + 1);
    }
  }
  return counts;
}

function similarNames(left, right) {
  const normalized = merchantKey(left);
  if (!normalized) return false;
  if (normalized === merchantKey(right) || matchesDamagedMerchant(left, right)) return true;
  const a = nameTrigrams(left);
  const b = nameTrigrams(right);
  const size = counts => [...counts.values()].reduce((sum, count) => sum + count, 0);
  const overlap = [...a].reduce((sum, [part, count]) => sum + Math.min(count, b.get(part) || 0), 0);
  return 2 * overlap >= 0.75 * (size(a) + size(b));
}

export function similarMerchant(left, right) {
  const names = [left.sourceTitle, ...(left.alternateSourceTitles || [])];
  return names.some(name => similarNames(name, right.sourceTitle));
}

export const postedMonths = row => row.statementMonths || [row.month];

export function installmentAmount(row, month) {
  const exact = row.installmentAmounts?.[month];
  if (exact !== undefined) return exact;
  const last = postedMonths(row).findLast(period => period < month);
  return row.installmentAmounts?.[last] ?? row.amount;
}

const sourceDigest = row => /-([a-f0-9]{16})-\d+$/.exec(row.id)?.[1];

export function statementSource(row, month) {
  return row.statementSources?.[month] ?? (row.month === month ? sourceDigest(row) : undefined);
}

export function mergeInstallment(target, row) {
  const dates = [...new Set([...postedMonths(target), ...postedMonths(row)])].sort();
  const amounts = Object.fromEntries(dates.map(month => [
    month, postedMonths(row).includes(month) ? installmentAmount(row, month) : installmentAmount(target, month),
  ]));
  const sources = Object.fromEntries(dates.flatMap(month => {
    const digest = statementSource(row, month) ?? statementSource(target, month);
    return digest ? [[month, digest]] : [];
  }));
  if (row.month < target.month) {
    target.month = row.month;
    target.index = row.index;
  }
  target.alternateSourceTitles = [...new Set([target.sourceTitle, row.sourceTitle,
    ...(target.alternateSourceTitles || []), ...(row.alternateSourceTitles || [])])].slice(0, 12);
  if (merchantKey(target.sourceTitle).includes("*") && !merchantKey(row.sourceTitle).includes("*")) {
    if (target.title === target.sourceTitle) target.title = row.title;
    target.sourceTitle = row.sourceTitle;
  }
  target.statementMonths = dates;
  target.installmentAmounts = amounts;
  target.statementSources = sources;
}

function trackSources(sources, row) {
  for (const month of postedMonths(row)) {
    if (!sources.has(month)) sources.set(month, new Set());
    sources.get(month).add(statementSource(row, month));
  }
}

function differentStatements(sources, row) {
  return postedMonths(row).every(month => {
    const seen = sources.get(month);
    if (!seen) return true;
    const digest = statementSource(row, month);
    return digest && !seen.has(undefined) && !seen.has(digest);
  });
}

export function reconcileInstallments(budget) {
  const plans = new Map();
  const aliases = new Map();
  budget.entries = budget.entries.filter(row => {
    const key = planCycle(row);
    if (!key) return true;
    const candidates = plans.get(key) || [];
    const compatible = candidates.filter(plan => differentStatements(plan.sources, row));
    const exact = compatible.filter(plan => planKey(plan.row) === planKey(row));
    const similar = compatible.filter(plan => installmentAmount(plan.row, row.month) === row.amount &&
      similarMerchant(plan.row, row));
    const match = exact.find(plan => installmentAmount(plan.row, row.month) === row.amount) ??
      exact[0] ?? (similar.length === 1 ? similar[0] : undefined);
    if (!match) {
      const sources = new Map();
      trackSources(sources, row);
      candidates.push({ row, sources });
      plans.set(key, candidates);
      return true;
    }
    trackSources(match.sources, row);
    mergeInstallment(match.row, row);
    aliases.set(row.id, match.row.id);
    return false;
  });
  if (!aliases.size) return budget;
  budget.payments = [...new Set(budget.payments.map(key => {
    const [id, month] = key.split(":");
    return aliases.has(id) ? aliases.get(id) + ":" + month : key;
  }))];
  return budget;
}
