import { postedMonths } from "./installments.js?v=1.0.2";
import { kinds, money, monthLabel, period, remaining, savings, isDebt, duration, statementRows,
  cardBalance, closingDateLabel, currentMonth } from "./model.js?v=1.0.2";

export const esc = value => String(value ?? "").replace(/[&<>"']/g, char =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

const empty = text => '<p class="empty">' + text + '</p>';
const add = (label, kind = "") => '<button class="primary" data-action="add" data-id="' +
  kind + '">＋ ' + label + '</button>';
const amount = value => '<span class="' + (value < 0 ? "negative" : "") + '">' + money(value) + '</span>';
const section = (title, content, button = "") => '<section><div class="section-title"><h2>' +
  title + '</h2>' + button + '</div>' + content + '</section>';
const monthPicker = month => '<div class="month"><button data-action="prev" aria-label="Önceki ay">‹</button><b>' +
  monthLabel(month) + '</b><button data-action="next" aria-label="Sonraki ay">›</button></div>';
const statementButton = (id, title) => '<button type="button" class="text-button" data-action="statement" data-id="' +
  esc(id) + '">' + esc(title) + '</button>';

function line(title, detail, right, icon, heading = "") {
  return '<div class="line"><span class="glyph" aria-hidden="true">' + icon +
    '</span><div class="line-text">' + (heading || '<strong>' + esc(title) + '</strong>') + '<small>' +
    esc(detail) + '</small></div>' + right + '</div>';
}
function ticks(rows, editable = false, incomeMonth = "") {
  return rows.map(row => {
    const payday = row.payDay && incomeMonth ? "Maaş günü " + closingDateLabel(incomeMonth, row.payDay) : "";
    const status = incomeMonth ? (row.paid ? "Alındı" : "Alınmadı") : "";
    const detail = [row.kind === "installment" ? "" : row.bank || row.category || kinds[row.kind],
      payday, status, duration(row)]
      .filter(Boolean).join(" · ");
    const label = row.kind === "lent" ? "Tahsil edildi" : incomeMonth ? "Alındı" : "Ödendi";
    return line(row.title, detail, '<b>' + money(row.amount) + '</b><input class="tick" type="checkbox" ' +
      'aria-label="' + esc(row.title + " · " + label) + '" data-payment="' + row.key + '" ' +
      (row.paid ? "checked " : "") + (incomeMonth > currentMonth() ? "disabled" : "") + '>' +
      (editable ? editButtons(row) : ""),
      row.kind === "lent" ? "↙" : "↗");
  }).join("");
}

function cardStatements(cards, balances) {
  let grandTotal = 0;
  const content = cards.map(card => {
    const balance = balances.find(item => item.card === card.id);
    if (!balance.hasStatement) return line(card.title,
      [card.bank, "Bu ay ekstre kaydı yok"].filter(Boolean).join(" · "), "", "▤",
      statementButton(card.id, card.title));
    grandTotal += balance.newDue;
    const title = card.title + " Ekstresi";
    const detail = [card.bank, balance.closing === 0 ? "Ödendi" : "Kalan " + money(balance.closing)]
      .filter(Boolean).join(" · ");
    const checkbox = '<input class="tick" type="checkbox" aria-label="' + esc(title + " · Ödendi") +
      '" data-card-payment="' + card.id + '" data-due="' + balance.due + '"' +
      (!balance.closing ? " checked" : balance.paid > 0 ? ' data-partial="true"' : "") + '>';
    return line(title, detail, '<b>' + money(balance.newDue) + '</b>' + checkbox, "▤",
      statementButton(card.id, title));
  }).join("");
  return content ? content + line("Ekstre toplamı", "", '<b>' + money(grandTotal) + '</b>', "∑") : "";
}

function paymentGroup(tag, rows, content, emptyText = "Bu ay bu grupta ödeme yok.") {
  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  return '<details class="payment-group" data-group="' + esc(tag) + '"><summary><span><strong>' +
    esc(tag) + '</strong><small>Bu ay toplamı <b>' + money(total) +
    '</b></small></span></summary>' + (rows.length ? content : empty(emptyText)) + '</details>';
}

function expenseGroups(state, outgoing, month) {
  const fixed = new Map([["Kira", []]]);
  for (const row of outgoing.filter(row => row.kind === "fixed")) {
    const tag = row.category || "Diğer sabit giderler";
    if (!fixed.has(tag)) fixed.set(tag, []);
    fixed.get(tag).push(row);
  }
  const loans = outgoing.filter(row => row.kind === "loan");
  const cardInstallments = outgoing.filter(row => row.kind === "installment" && row.card);
  const otherInstallments = outgoing.filter(row => row.kind === "installment" && !row.card);
  const debts = outgoing.filter(row => row.kind === "owed");
  const once = outgoing.filter(row => row.kind === "expense" && !row.card);
  const fixedGroups = [...fixed].map(([tag, rows]) => paymentGroup(tag, rows, ticks(rows))).join("");
  return fixedGroups +
    paymentGroup("Kredi kartı taksitleri", cardInstallments, installmentBankGroups(state, cardInstallments, month)) +
    paymentGroup("Banka kredileri", loans, ticks(loans), "Seçili ayda planlanan banka kredisi ödemesi yok.") +
    (otherInstallments.length ? paymentGroup("Diğer taksitler", otherInstallments, ticks(otherInstallments, true)) : "") +
    (debts.length ? paymentGroup("Şahsi borçlar", debts, ticks(debts)) : "") +
    (once.length ? paymentGroup("Tek seferlik giderler", once, ticks(once)) : "");
}

function incomeGroups(plan, month) {
  const groups = ["salary", "income"].map(kind => {
    const rows = plan.income.filter(row => row.kind === kind);
    const details = ticks(rows, false, month);
    return paymentGroup(kind === "salary" ? "Maaşlar" : "Ek gelirler", rows, details,
      "Seçili ayda bu grupta gelir yok.");
  }).join("");
  return groups + (plan.incoming.length ? paymentGroup("Tahsilatlar", plan.incoming, ticks(plan.incoming)) : "");
}

function dashboardLists(state, plan, month) {
  const cards = state.entries.filter(row => row.kind === "card");
  const list = (title, content) => content ? section(title, '<div class="list">' + content + '</div>') : "";
  const carried = plan.balances.filter(balance => balance.pastDue > 0).map(balance => {
    const card = cards.find(item => item.id === balance.card);
    return line(card.title, "Devreden borç", '<b>' + money(balance.pastDue) + '</b>', "↪",
      statementButton(card.id, card.title));
  }).join("");
  return list("Kart ekstreleri", cardStatements(cards, plan.balances)) +
    list("Geçmiş aydan kalan borç", carried) +
    section("Giderler", '<div class="payment-groups">' + expenseGroups(state, plan.outgoing, month) + '</div>') +
    section("Gelirler", '<div class="payment-groups">' + incomeGroups(plan, month) + '</div>');
}
export function home(state, month) {
  const plan = period(state, month);
  const target = state.profile.target || 0;
  const ready = plan.incomeRecorded && month <= currentMonth();
  const greeting = state.profile.name ? "Merhaba, " + state.profile.name : "Bütçe özeti";
  return '<div class="intro"><div><p class="eyebrow">AYLIK BÜTÇE</p><h1>' +
    esc(greeting) + '</h1></div>' + add("Ekle") + '</div>' +
    monthPicker(month) +
    '<article class="hero"><small>Ay sonu tahmini</small><strong>' + amount(plan.net) +
    '</strong><div class="hero-grid"><div><small>↙ Gelir</small><b>' + money(plan.plannedIn) +
    '</b></div><div><small>↗ Gider</small><b>' + money(plan.plannedOut) + '</b></div></div></article>' +
    '<div class="metrics"><article><small>Bekleyen ödemeler</small><b>' + money(plan.pending) +
    '</b></article><article><small>' + (target ? "Birikim hedefine fark" : "Gerçekleşen nakit") +
    '</small><b>' + amount(ready ? (target ? plan.savingsNet - target : plan.actual) : 0) + '</b></article></div>' +
    dashboardLists(state, plan, month);
}
function editButtons(row) {
  return '<button class="soft" data-action="edit" data-id="' + row.id + '">Düzenle</button>';
}
export function records(state) {
  const entries = state.entries.filter(row => !row.card);
  return '<div class="intro"><h1>Kayıtlar</h1>' + add("Ekle") + '</div>' +
    ["Gelirler", "Giderler", "Şahsi borçlar"].map((title, index) => {
      const groups = [["salary", "income"], ["fixed", "expense"], ["owed", "lent"]];
      const matching = entries.filter(row => groups[index].includes(row.kind));
      return section(title, '<div class="list">' + (matching.map(row => {
        let detail = kinds[row.kind] + " · " + monthLabel(row.month);
        if (index === 0 || row.kind === "fixed") detail += " · " + (row.months ? row.months + " ay" : "Süresiz");
        if (row.kind === "salary" && row.payDay) detail += " · Ayın " + row.payDay + ". günü";
        if (isDebt(row.kind)) detail += " · Kalan " + money(remaining(state, row));
        return line(row.title, detail, '<b>' + money(row.amount) + '</b>' + editButtons(row), "•");
      }).join("") || empty("Henüz kayıt yok.")) + '</div>');
    }).join("");
}
export function bankStatement(state, card, month) {
  const rows = statementRows(period(state, month).outgoing, card.id, month);
  const balance = cardBalance(state, card.id, month);
  return '<p class="statement-total">' + money(balance.due) + '</p><p class="muted">Ödenen ' +
    money(balance.paid) + ' · Kalan ' + money(balance.closing) + '</p>' +
    '<button type="button" class="soft statement-payment" data-action="record-card-payment" data-id="' + card.id +
    '">Ödeme tutarını düzenle</button><div class="list">' +
    (rows.map(row => line(row.title, [row.category, duration(row)]
      .filter(Boolean).join(" · "), '<b>' + money(row.amount) + '</b>' + editButtons(row), "•"))
      .join("") || empty("Bu ay için ekstre kaydı yok.")) + '</div>';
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
  return '<div class="intro"><h1>Bankalar</h1></div>' + monthPicker(month) +
    section("Kredi kartları", '<div class="bank-grid">' + (cards.map(card => {
      const balance = remaining(state, card);
      return '<article class="bank-card"><small>' + esc(card.bank) + '</small><h3>' + statementButton(card.id, card.title) +
        '</h3>' + (card.closingDay ? '<small>Hesap kesimi · ' + closingDateLabel(month, card.closingDay) + '</small>' : "") +
        '<div class="metrics"><div><small>Kalan borç</small><b>' + money(balance) +
        '</b></div><div><small>Kullanılabilir limit</small><b>' + money(card.limit - balance) +
        '</b></div><div><small>Toplam limit</small><b>' + money(card.limit) + '</b></div></div>' +
        '<div class="actions"><button class="soft" data-action="pdf" data-id="' + card.id +
        '">PDF ekstre</button><button class="soft" data-action="manual" data-id="' + card.id +
        '">Ödeme planla</button>' + editButtons(card) + '</div></article>';
    }).join("") || '<div class="list">' + empty("Henüz kredi kartı yok.") + '</div>') + '</div>', add("Kart ekle", "card")) +
    section("Banka kredileri", '<div class="list">' + (loans.map(loan => {
      const left = remaining(state, loan);
      return line(loan.title, loan.bank + " · " + Math.ceil(left / loan.monthly) +
        " ödeme kaldı · Aylık " + money(loan.monthly), '<b>' + money(left) + '</b>' + editButtons(loan), "↗");
    }).join("") || empty("Henüz kredi yok.")) + '</div>', add("Kredi ekle", "loan"));
}
export function savingView(state, month) {
  const plan = period(state, month);
  const balance = savings(state, month);
  const target = state.profile.target || 0;
  const ready = plan.incomeRecorded && month <= currentMonth();
  return '<div class="intro"><h1>Birikim</h1><button class="soft" data-action="profile">Hedefi düzenle</button></div>' +
    '<div class="month"><button data-action="prev" aria-label="Önceki ay">‹</button><b>' +
    monthLabel(month) + '</b><button data-action="next" aria-label="Sonraki ay">›</button></div>' +
    '<article class="hero"><small>Birikim hesabı</small><strong>' +
    amount(balance.total) + '</strong><div class="hero-grid"><div><small>Bu ay ayrılan</small><b>' +
    amount(Math.max(0, balance.monthNet)) + '</b></div><div><small>Aylık hedef</small><b>' + money(target) +
    '</b></div></div></article><div class="metrics"><article><small>Bu ay hedefe fark</small><b>' +
    (target ? amount(ready ? balance.monthNet - target : 0) : "—") + '</b></article><article><small>Birikimli hedef farkı</small><b>' +
    (target ? amount(balance.targetGap) : "—") + '</b></article><article><small>Gerçekleşen net nakit</small><b>' +
    amount(balance.actual) + '</b></article><article><small>Bu ayın sonucu</small><b>' +
    amount(balance.monthNet) + '</b></article></div>' +
    (ready ? "" : '<p class="empty">Bu ayın birikimi, geliri Alındı olarak işaretlediğinde hesaplanır.</p>');
}
