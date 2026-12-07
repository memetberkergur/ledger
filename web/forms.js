import { banks, categories, kinds, isDebt, toCents, id } from "./model.js?v=1.0.2";
import { esc } from "./views.js?v=1.0.2";

const options = (values, selected) => Object.entries(values).map(([value, label]) =>
  '<option value="' + esc(value) + '"' + (value === selected ? " selected" : "") + '>' +
  esc(label) + '</option>').join("");
const choices = items => Object.fromEntries(items.map(item => [item, item]));
const field = (label, input) => '<label>' + label + input + '</label>';
const input = (name, value, attributes = "") =>
  '<input name="' + name + '" value="' + esc(value) + '" ' + attributes + '>';
const select = (name, values, value) => '<select name="' + name + '">' +
  options(values, value) + '</select>';
const decimal = 'type="number" inputmode="decimal" min="0" step="0.01" max="10000000000" required';
const integer = 'type="number" inputmode="numeric" max="120" step="1" required';
const end = '<button class="primary full" type="submit">Kaydet</button>';

export function profileForm(profile) {
  return '<form>' + field("Görünen ad (isteğe bağlı)", input("name", profile.name, 'maxlength="100" autocomplete="given-name"')) +
    field("Aylık birikim hedefi (₺)", input("target", (profile.target || 0) / 100, decimal)) + end +
    '<button class="soft full" type="button" data-action="alerts">Bildirimler</button></form>';
}

function cardReminderFields(entry) {
  return field("Hesap kesim günü", input("closingDay", entry.closingDay || "",
    'type="number" inputmode="numeric" min="1" max="31" step="1" placeholder="1–31"')) +
    field("Kesimden kaç gün sonra son ödeme?", input("paymentDays", entry.paymentDays ?? 10,
      'type="number" inputmode="numeric" min="1" max="31" step="1"')) +
    '<label class="check-label"><input type="checkbox" name="cardAlerts"' +
    (entry.cardAlerts ? " checked" : "") + '> Bu kart için bildirim gönder</label>' +
    '<p class="muted">Kesimden 10, 3 ve 1 gün önce hatırlatır. Ödenmemiş ekstre için son ödeme tarihinden bir gün önce uyarır. Bildirim iznini Profil’den açabilirsin.</p>';
}

function regularReminderFields(entry) {
  return '<label class="check-label"><input type="checkbox" name="regularAlert"' +
    (entry.regularAlert ? " checked" : "") + '> Bu kayıt için hatırlatma al</label>' +
    field("Her ay hangi gün?", input("reminderDay", entry.reminderDay || entry.payDay || "",
      'type="number" inputmode="numeric" min="1" max="31" step="1" placeholder="1–31"')) +
    field("Bildirimi ne zaman almak istersin?", select("reminderLead", {
      0: "Aynı gün", 1: "1 gün önce", 3: "3 gün önce", 7: "7 gün önce", 10: "10 gün önce",
    }, String(entry.reminderLead ?? 0)));
}

export function entryForm(entry, cards, creating) {
  const { kind } = entry;
  const bankKind = kind === "loan" || kind === "card";
  const regular = ["salary", "income", "fixed"].includes(kind);
  const linked = ["expense", "installment"].includes(kind);
  const date = new Date().toLocaleDateString("sv-SE");
  const purchaseDate = entry.purchaseDate || (creating ?
    (date.startsWith(entry.month + "-") ? date : entry.month + "-01") : "");
  const labels = { loan: "Başlangıçtaki kalan borç",
    owed: "Kalan borç", lent: "Kalan alacak", installment: "Taksit tutarı" };
  return '<form>' +
    (creating && !entry.card ? field("Kayıt türü", select("kind", kinds, kind)) : '') +
    field("Ad", input("title", entry.title, 'required maxlength="100"')) +
    (bankKind ? field("Banka", select("bank", choices(banks), entry.bank)) : "") +
    field(kind === "card" ? "Bakiye ayı" : "Başlangıç ayı", input("month", entry.month,
      'type="month" min="2000-01" max="2099-12" required')) +
    (kind === "card" ? field("Toplam limit (₺)", input("limit", entry.limit === undefined ? "" : entry.limit / 100, decimal)) +
      cardReminderFields(entry) +
      field("Giriş biçimi", select("balanceMode", { debt: "Borç", available: "Kullanılabilir limit" }, "debt")) : "") +
    field((kind === "card" ? "Borç veya kullanılabilir limit" : labels[kind] || "Tutar") + " (₺)",
      input("amount", entry.amount === undefined ? "" : entry.amount / 100, decimal)) +
    (isDebt(kind) ? field("Aylık ödeme (₺)", input("monthly", entry.monthly ? entry.monthly / 100 : "", decimal)) : "") +
    (["salary", "income"].includes(kind) ? field(kind === "salary" ? "Maaş günü" : "Gelir günü",
      input("payDay", entry.payDay || entry.reminderDay || 1,
      'type="number" inputmode="numeric" min="1" max="31" step="1" placeholder="1–31"')) : "") +
    (regular ? field("Kaç ay? (0 = süresiz)", input("months", entry.months || 0, integer + ' min="0"')) : "") +
    (regular ? regularReminderFields(entry) : "") +
    (kind === "installment" ? '<div class="pair">' +
      field("İlk gösterilecek taksit", input("index", entry.index || 1, integer + ' min="1"')) +
      field("Toplam taksit", input("months", entry.months || 2, integer + ' min="1"')) + '</div>' : "") +
    (["fixed", "expense", "installment"].includes(kind) ?
      field("Kategori", select("category", choices(categories), entry.category || "Diğer giderler")) : "") +
    (linked ? field("Bağlı kredi kartı", select("card", { "": "Yok",
      ...Object.fromEntries(cards.map(card => [card.id, card.title])) }, entry.card)) : "") +
    (kind === "expense" && !entry.sourceDate ? '<div data-purchase-date hidden>' +
      field("İşlem tarihi", input("purchaseDate", purchaseDate, 'type="date" min="2000-01-01" max="2099-12-31"')) +
      '<p class="muted">Kesimden sonraki harcama bir sonraki aya eklenir.</p></div>' : "") +
    end + (!creating ? '<button class="danger full" type="button" data-action="delete" data-id="' +
      entry.id + '">Kaydı sil</button>' : "") + '</form>';
}

export function readEntry(values, existing) {
  const data = Object.fromEntries(values);
  const limit = toCents(data.limit || 0);
  const entered = toCents(data.amount);
  const available = data.balanceMode === "available";
  if (available && entered > limit) throw new Error("Kullanılabilir limit toplam limiti aşamaz.");
  const closingDay = Number(data.closingDay || 0);
  const paymentDays = Number(data.paymentDays || 10);
  const cardAlerts = values.has("cardAlerts");
  const regularAlert = values.has("regularAlert");
  const reminderDay = Number(data.reminderDay || data.payDay || 0);
  const reminderLead = Number(data.reminderLead || 0);
  if (regularAlert && !reminderDay) throw new Error("Hatırlatma için ayın gününü gir.");
  if (cardAlerts && !closingDay) throw new Error("Hatırlatma için hesap kesim gününü gir.");
  return {
    ...existing, ...data, id: existing.id || id(), purchaseDate: data.card ? data.purchaseDate || "" : "",
    amount: available ? limit - entered : entered, limit, closingDay, paymentDays, cardAlerts,
    payDay: Number(data.payDay || 0), regularAlert, reminderDay, reminderLead,
    monthly: toCents(data.monthly || 0), months: Number(data.months || 0),
    index: Number(data.index || 1),
  };
}
export function pdfForm() {
  return '<form>' + field("Ekstre dosyası", '<input name="pdf" type="file" accept="application/pdf,.pdf" required>') +
    '<button class="primary full">İşlemleri tara</button></form>';
}
export function cardPaymentForm(balance) {
  return '<form>' + field("Bu ay ödenen toplam (₺)", input("paid", balance.paid / 100, decimal)) + end + '</form>';
}

export function importForm(rows, { label, totalLabel, cards, selectedCard, bank }) {
  const period = label ? '<p><strong>Ekstre ayı:</strong> ' + esc(label) + '</p>' :
    '<p class="muted">PDF’de hesap kesim tarihi bulunamadı.</p>' +
    field("Ekstre ayı", input("month", "", 'type="month" min="2000-01" max="2099-12" required'));
  return '<form>' + period + (totalLabel ? '<p>Ekstre borcu <strong>' + esc(totalLabel) + '</strong></p>' : "") +
    (bank ? '<p class="muted">PDF’de görünen banka: ' + esc(bank) + '</p>' : "") +
    field("Ekstrenin kaydedileceği kart", '<select name="card" required>' +
      options({ "": "Kart seçin", ...Object.fromEntries(cards.map(card =>
        [card.id, [card.bank, card.title].filter(Boolean).join(" · ")])) }, selectedCard) + '</select>') +
    field("Ekstre ödendi mi?",
    '<select name="paid" required><option value="">Durum seçin</option>' +
    '<option value="yes">Tamamı ödendi</option><option value="partial">Bir kısmı ödendi</option>' +
    '<option value="no">Ödenmedi</option></select>') +
    '<div data-partial-amount hidden>' + field("Ödenen tutar (₺)", input("partial", "", decimal.replace(" required", ""))) +
    '</div>' +
    '<p class="muted">Giderleri kontrol edin. Hariç tutmak istediğiniz satırın işaretini kaldırın.</p>' +
    rows.map((row, index) => '<div class="import-row"><label class="check-label"><input type="checkbox" name="use' +
      index + '" checked> ' + esc(row.date) + '</label>' +
      field("İşlem", input("title" + index, row.title, 'required maxlength="100"')) +
      '<div class="pair">' + field("Tutar (₺)", input("amount" + index, row.amount / 100, decimal)) +
      field("Kategori", select("category" + index, choices(categories), row.category)) + '</div>' +
      '<div class="pair">' + field("Taksit sırası", input("index" + index, row.index, integer + ' min="1"')) +
      field("Toplam taksit", input("total" + index, row.total, integer + ' min="1"')) + '</div></div>').join("") +
    '<button class="primary full">Seçilenleri içe aktar</button></form>';
}
