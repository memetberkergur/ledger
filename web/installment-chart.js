import { money, monthLabel, period, shift } from "./model.js?v=1.0.2";

const wholeLira = new Intl.NumberFormat("tr-TR", {
  style: "currency", currency: "TRY", maximumFractionDigits: 0,
});

const chartColors = ["#338369", "#4b72a5", "#b76a46", "#8162a0", "#9a751e",
  "#a64e72", "#347c87", "#796f32", "#555e88", "#8c5d4c"];
const chartColor = index => chartColors[index] ??
  "hsl(" + Math.round((150 + index * 137.5) % 360) + " 42% 43%)";

export function monthlyInstallmentLoad(state, start) {
  const cards = new Map(state.entries.filter(row => row.kind === "card").map(row => [row.id, row.bank || row.title]));
  const activePlans = new Set();
  let lastMonth = "";
  for (const row of state.entries) {
    if (row.kind !== "installment" || !cards.has(row.card) || row.month > start) continue;
    const last = shift(row.month, row.months - row.index);
    if (last < start) continue;
    activePlans.add(row.id);
    if (last > lastMonth) lastMonth = last;
  }

  const rows = [];
  for (let month = start; month <= lastMonth; month = shift(month, 1)) {
    const amounts = new Map();
    let total = 0;
    for (const row of period(state, month).outgoing) {
      if (!activePlans.has(row.id)) continue;
      const bank = cards.get(row.card);
      amounts.set(bank, (amounts.get(bank) || 0) + row.amount);
      total += row.amount;
    }
    rows.push({ month, total, amounts });
  }
  return rows;
}

const bankName = entry => entry.bank || entry.title;

function bankPalette(state) {
  const banks = [...new Set(state.entries.filter(row => row.kind === "card" || row.kind === "loan").map(bankName))]
    .sort((left, right) => left.localeCompare(right, "tr"));
  return new Map(banks.map((bank, index) => [bank, chartColor(index)]));
}

function legendItem(bank, color, amount = "") {
  return '<span><i aria-hidden="true" style="--bank-color:' + color + '"></i>' + bank + amount + '</span>';
}

export function installmentChart(state, month, esc) {
  const rows = monthlyInstallmentLoad(state, month);
  const palette = bankPalette(state);
  const banks = [...palette.keys()].filter(bank => rows.some(row => row.amounts.has(bank)));
  const maximum = Math.max(0, ...rows.flatMap(row => [...row.amounts.values()]));
  if (!maximum) return "";

  const groups = rows.map(row => {
    const month = monthLabel(row.month);
    const label = [month, ...banks.map(bank => bank + " " + money(row.amounts.get(bank) || 0))].join(", ");
    const bars = banks.map(bank => {
      const amount = row.amounts.get(bank) || 0;
      return '<i title="' + esc(bank + " · " + money(amount)) + '" style="--bank-color:' + palette.get(bank) +
        ';height:' + amount / maximum * 100 + '%"></i>';
    }).join("");
    return '<li role="img" aria-label="' + esc(label) + '"><div class="installment-bars" aria-hidden="true">' +
      bars + '</div><abbr title="' + month + '">' + month.split(" ")[0].slice(0, 3) + '</abbr><b>' +
      wholeLira.format(row.total / 100) + '</b></li>';
  }).join("");
  const legend = banks.map(bank => legendItem(esc(bank), palette.get(bank))).join("");
  return '<div class="installment-load"><div class="installment-legend bank-bar-legend">' + legend + '</div>' +
    '<div class="installment-scroll" tabindex="0" role="region" aria-label="Banka taksit grafiği">' +
    '<ul class="installment-bar-grid" style="--months:' + rows.length + ';--bank-count:' + banks.length + '">' +
    groups + '</ul></div></div>';
}

export function installmentDistribution(state, month, esc) {
  const merchants = new Map();
  for (const row of period(state, month).outgoing) {
    if (row.kind !== "installment") continue;
    const key = row.title.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr");
    const group = merchants.get(key) || { title: row.title, amount: 0 };
    group.amount += row.amount;
    merchants.set(key, group);
  }
  const installments = [...merchants.values()].sort((left, right) => right.amount - left.amount);
  return distributionRing(installments, esc);
}

export function expenseDistribution(state, plan, esc) {
  const totals = new Map();
  const add = (title, amount) => {
    if (amount > 0) totals.set(title, (totals.get(title) || 0) + amount);
  };
  let directExpenses = 0;
  for (const row of plan.outgoing) {
    if (row.card) continue;
    const labels = { loan: "Banka kredileri", installment: "Taksitler", owed: "Şahsi borçlar" };
    add(row.category || labels[row.kind] || "Diğer giderler", row.amount);
    directExpenses += row.amount;
  }
  const cards = new Map(state.entries.filter(row => row.kind === "card").map(row => [row.id, bankName(row)]));
  for (const balance of plan.balances) {
    if (balance.hasStatement) add(cards.get(balance.card), balance.due);
  }
  add("Beklenen kart giderleri", plan.plannedOut - directExpenses - plan.statementTotal);
  const breakdown = [...totals].map(([title, amount]) => ({ title, amount }))
    .sort((left, right) => right.amount - left.amount);
  return distributionRing(breakdown, esc);
}

function distributionRing(entries, esc) {
  if (!entries.length) return "";
  const total = entries.reduce((sum, row) => sum + row.amount, 0);
  let share = 0;
  const segments = [];
  const legend = entries.map((row, index) => {
    const color = chartColor(index);
    const end = (share + row.amount) / total * 100;
    segments.push(color + " " + share / total * 100 + "% " + end + "%");
    share += row.amount;
    return legendItem(esc(row.title), color, '<b>' + wholeLira.format(row.amount / 100) + '</b>');
  });
  return '<div class="installment-load debt-distribution"><div class="bank-debt-ring" ' +
    'style="--debt-colors:' + segments.join(",") + '" aria-hidden="true"><b>' +
    wholeLira.format(total / 100) + '</b></div><div class="installment-legend debt-legend">' +
    legend.join("") + '</div></div>';
}
