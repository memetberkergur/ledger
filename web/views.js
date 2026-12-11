import { expenseDistribution, installmentChart, installmentDistribution } from "./installment-chart.js?v=1.0.2";
import { savingsChart } from "./savings-charts.js?v=1.0.2";
import { postedMonths } from "./installments.js?v=1.0.2";
import { kinds, money, monthLabel, period, remaining, savingMonth, incomePayDay, isRent, duration, statementRows,
  cardBalance, closingDateLabel, currentMonth, shift } from "./model.js?v=1.0.2";

export const esc = value => String(value ?? "").replace(/[&<>"']/g, char =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

const empty = text => '<p class="empty">' + text + '</p>';
const add = (label, kind = "") => '<button class="primary" data-action="add" data-id="' +
  kind + '">＋ ' + label + '</button>';
const amount = value => '<span class="' + (value < 0 ? "negative" : "") + '">' + money(value) + '</span>';
const section = (title, content, button = "") => '<section><div class="section-title"><h2>' +
  title + '</h2>' + button + '</div>' + content + '</section>';
const screenHeading = (title, action = "") => '<div class="screen-heading"><h1>' +
  esc(title) + '</h1>' + action + '</div>';
const monthPicker = month => '<div class="month"><button data-action="prev" aria-label="Önceki ay">‹</button><b>' +
  monthLabel(month) + '</b><button data-action="next" aria-label="Sonraki ay">›</button></div>';
const statementButton = (id, title) => '<button type="button" class="text-button" data-action="statement" data-id="' +
  esc(id) + '">' + esc(title) + '</button>';

function line(title, detail, right, icon, heading = "") {
  return '<div class="line"><span class="glyph" aria-hidden="true">' + icon +
    '</span><div class="line-text">' + (heading || '<strong>' + esc(title) + '</strong>') + '<small>' +
    esc(detail) + '</small></div>' + right + '</div>';
}
function paymentTick(row, label = "Ödendi") {
  return '<input class="tick" type="checkbox" aria-label="' + esc(row.title + " · " + label) +
    '" data-payment="' + esc(row.key) + '" ' + (row.paid ? "checked " : "") + '>';
}

function cardStatementLine(card, balance) {
  if (!balance.hasStatement && !balance.pastDue) return "";
  const title = "Ekstre ödemesi";
  const detail = [balance.closing === 0 ? "Ödendi" : "Kalan " + money(balance.closing),
    balance.pastDue ? "Devreden " + money(balance.pastDue) : ""].filter(Boolean).join(" · ");
  const checkbox = '<input class="tick" type="checkbox" aria-label="' +
    esc(card.title + " · Ekstre ödendi") + '" data-card-payment="' + esc(card.id) + '" data-due="' +
    balance.due + '"' + (!balance.closing ? " checked" : balance.paid > 0 ? ' data-partial="true"' : "") + '>';
  return line(title, detail, '<b>' + money(balance.due) + '</b>' + checkbox, "▤", statementButton(card.id, title));
}

function paymentGroup(tag, rows, content, emptyText = "Bu ay bu grupta ödeme yok.") {
  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  return '<details class="payment-group" data-group="' + esc(tag) + '"><summary><span><strong>' +
    esc(tag) + '</strong><small>Bu ay toplamı <b>' + money(total) +
    '</b></small></span></summary>' + (rows.length ? content : empty(emptyText)) + '</details>';
}

export function home(state, month) {
  const plan = period(state, month);
  const distribution = expenseDistribution(state, plan, esc);
  const installments = installmentDistribution(state, month, esc);
  const greeting = state.profile.name ? "Merhaba, " + state.profile.name : "Bütçe özeti";
  return '<div class="dashboard-screen">' + screenHeading(greeting, add("Ekle")) +
    monthPicker(month) +
    '<article class="hero dashboard-hero"><div class="dashboard-balance"><div><small class="chart-key chart-key-net">Bakiye</small><strong>' + amount(plan.net) +
    '</strong></div>' + savingsChart(state, month, true) + '</div>' +
    '<div class="hero-grid"><div><small>Gelir</small><b>' + money(plan.plannedIn) +
    '</b></div><div><small class="chart-key chart-key-expenses">Gider</small><b>' + money(plan.plannedOut) + '</b></div></div></article>' +
    (distribution ? section("Gider dağılımı", distribution) : "") +
    (installments ? section("Bu ayın taksit dağılımı", installments) : "") + '</div>';
}
function editButtons(row) {
  return '<button class="soft" data-action="edit" data-id="' + row.id + '">Düzenle</button>';
}
function recordDetail(row, active, month) {
  if (!active) return kinds[row.kind] + " · Başlangıç " + monthLabel(row.month);
  if (isRent(row)) return active.paid ? "Ödendi · Ayın 5’i" : "Ayın 5’inde ödenecek";
  if (["salary", "income"].includes(row.kind)) {
    return (active.paid ? "Alındı" : "Bekleniyor") + " · " + closingDateLabel(month, incomePayDay(row));
  }
  if (row.kind === "installment") return duration(active);
  return row.category || kinds[row.kind];
}

export function records(state, month) {
  const plan = period(state, month);
  const entries = state.entries.filter(row => !row.card);
  const active = new Map([...plan.income, ...plan.incoming, ...plan.outgoing].map(row => [row.id, row]));
  const groups = [
    ["Kira", entries.filter(isRent)],
    ["Gelirler", entries.filter(row => ["salary", "income"].includes(row.kind))],
    ["Giderler", entries.filter(row => !isRent(row) && ["fixed", "expense", "installment"].includes(row.kind))],
    ["Şahsi borçlar", entries.filter(row => ["owed", "lent"].includes(row.kind))],
  ];
  return screenHeading("Kayıtlar", add("Ekle")) + monthPicker(month) +
    groups.filter(([, rows]) => rows.length).map(([title, rows]) => section(title, '<div class="list">' +
      rows.map(row => {
        const item = active.get(row.id);
        const personal = row.kind === "owed" || row.kind === "lent";
        const detail = personal ? kinds[row.kind] + " · Kalan " + money(remaining(state, row, month)) :
          recordDetail(row, item, month);
        const tick = personal && item ? paymentTick(item, row.kind === "lent" ? "Tahsil edildi" : "Ödendi") : "";
        return line(row.title, detail, '<b>' + money(item?.amount ?? row.amount) + '</b>' + tick + editButtons(row), "•");
      }).join("") + '</div>')).join("") + (groups.some(([, rows]) => rows.length) ? "" : empty("Henüz kayıt yok."));
}
export function bankStatement(state, card, month) {
  const rows = statementRows(period(state, month).outgoing, card.id, month);
  const balance = cardBalance(state, card.id, month);
  const charges = state.entries.filter(row => row.card === card.id && row.month === month && row.purchaseDate);
  return '<p class="statement-total">' + money(balance.due) + '</p><p class="muted">Ödenen ' +
    money(balance.paid) + ' · Kalan ' + money(balance.closing) + '</p>' +
    '<button type="button" class="soft statement-payment" data-action="record-card-payment" data-id="' + card.id +
    '">Ödeme tutarını düzenle</button><div class="list">' +
    (rows.map(row => line(row.title, [row.category, duration(row)]
      .filter(Boolean).join(" · "), '<b>' + money(row.amount) + '</b>' + editButtons(row), "•"))
      .join("") || empty("Bu ay için ekstre kaydı yok.")) + '</div>' +
    (balance.importedStatement ? '<button type="button" class="danger statement-payment" data-action="delete-statement" data-id="' +
      esc(card.id) + '">Ekstreyi sil</button>' : "") +
    (charges.length ? section("Eklenen kart harcamaları", '<div class="list">' + charges.map(row =>
      line(row.title, "", '<b>' + money(row.amount) + '</b>' + editButtons(row), "↗")).join("") + '</div>') : "");
}

function installmentRows(state, rows, month) {
  const names = new Map(state.entries.filter(row => row.kind === "card").map(row => [row.id, row.title]));
  return rows.map(row => {
    const status = postedMonths(row).includes(month) ? "Ekstreye dahil" : "Beklenen";
    const detail = [names.get(row.card), duration(row), status].join(" · ");
    return line(row.title, detail, '<b>' + money(row.amount) + '</b>', "↗");
  }).join("");
}

function installmentBankGroups(state, rows, month) {
  const banks = new Map(state.entries.filter(row => row.kind === "card")
    .map(row => [row.id, row.bank || row.title]));
  const groups = new Map();
  for (const row of rows) {
    const bank = banks.get(row.card);
    if (!groups.has(bank)) groups.set(bank, []);
    groups.get(bank).push(row);
  }
  return '<div class="payment-groups installment-banks">' +
    [...groups].sort(([left], [right]) => left.localeCompare(right, "tr")).map(([bank, installments]) =>
      paymentGroup(bank, installments, installmentRows(state, installments, month))).join("") + '</div>';
}

export function banking(state, month) {
  const cards = state.entries.filter(row => row.kind === "card");
  const loans = state.entries.filter(row => row.kind === "loan");
  const plan = period(state, month);
  const installmentLoad = installmentChart(state, month, esc);
  const installments = plan.outgoing.filter(row => row.kind === "installment" && row.card);
  const loanPayments = new Map(plan.outgoing.filter(row => row.kind === "loan").map(row => [row.id, row]));
  return screenHeading("Bankalar") + monthPicker(month) +
    (installmentLoad ? section("Kalan taksitler", installmentLoad) : "") +
    section("Kredi kartları", '<div class="bank-grid">' + (cards.map(card => {
      const balance = remaining(state, card);
      const statement = cardStatementLine(card, plan.balances.find(item => item.card === card.id));
      return '<article class="bank-card"><small>' + esc(card.bank) + '</small><h3>' + statementButton(card.id, card.title) +
        '</h3>' + (card.closingDay ? '<small>Hesap kesimi · ' + closingDateLabel(month, card.closingDay) + '</small>' : "") +
        '<div class="metrics"><div><small>Kalan borç</small><b>' + money(balance) +
        '</b></div><div><small>Kullanılabilir limit</small><b>' + money(card.limit - balance) +
        '</b></div><div><small>Toplam limit</small><b>' + money(card.limit) + '</b></div></div>' + statement +
        '<div class="actions"><button class="soft" data-action="pdf" data-id="' + card.id +
        '">PDF ekstre</button><button class="soft" data-action="manual" data-id="' + card.id +
        '">Harcama ekle</button>' + editButtons(card) + '</div></article>';
    }).join("") || '<div class="list">' + empty("Henüz kredi kartı yok.") + '</div>') + '</div>', add("Kart ekle", "card")) +
    section("Banka kredileri", '<div class="list">' + (loans.map(loan => {
      const left = remaining(state, loan);
      const payment = loanPayments.get(loan.id);
      return line(loan.title, loan.bank + " · " + Math.ceil(left / loan.monthly) +
        " ödeme kaldı · Aylık " + money(payment?.amount ?? loan.monthly),
        '<b>' + money(left) + '</b>' + (payment ? paymentTick(payment) : "") + editButtons(loan), "↗");
    }).join("") || empty("Henüz kredi yok.")) + '</div>', add("Kredi ekle", "loan")) +
    (installments.length ? section("Kredi kartı taksitleri", installmentBankGroups(state, installments, month)) : "");
}
function monthClosingControl(month, closing) {
  const name = esc(monthLabel(month).split(" ")[0]);
  if (closing) {
    return '<button class="soft month-closing" data-action="reopen-month">' + name + ' ayını yeniden aç</button>';
  }
  if (month > currentMonth()) return "";
  return '<button class="primary month-closing" data-action="close-month">' + name + ' ayını kapat</button>';
}

export function savingView(state, month, chartOffset = 0) {
  const { total, closing, income, expenses, net } = savingMonth(state, month);
  return '<div class="savings-screen">' + screenHeading("Birikim", monthClosingControl(month, closing)) +
    '<article class="hero savings-total"><small>Toplam birikim</small><strong>' + amount(total) + '</strong></article>' +
    monthPicker(month) +
    '<article class="savings-month"><div class="savings-difference"><small class="chart-key chart-key-net">Ayın farkı</small><strong>' +
    amount(net) + '</strong></div>' +
    '<div class="savings-breakdown"><div><small>Gelir</small><b>' + money(income) +
    '</b></div><div><small class="chart-key chart-key-expenses">Gider</small><b>' + money(expenses) + '</b></div></div></article>' +
    savingsChart(state, shift(month, chartOffset)) + '</div>';
}
