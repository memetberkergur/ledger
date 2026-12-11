import { drawSavingsChart } from "./savings-charts.js?v=1.0.2";
import { changeBudget, loadBudget } from "./budget-store.js?v=1.0.2";
import { kinds, currentMonth, monthLabel, shift, toCents, money, cardBalance } from "./model.js?v=1.0.2";
import { home, records, banking, bankStatement, savingView, esc } from "./views.js?v=1.0.2";
import { entryForm, readEntry, profileForm, pdfForm, importForm, cardPaymentForm } from "./forms.js?v=1.0.2";
import { reminderSettings, alertContext, alertsEnabled, enableAlerts, syncAlerts, disableAlerts,
  sendTestAlert } from "./closing-alerts.js?v=1.0.2";

const main = document.querySelector("#main");
const modal = document.querySelector("#modal");
const notification = document.querySelector("#toast");
const views = { home, records, banks: banking, savings: savingView };
let state;
let tab = "home";
let month = currentMonth();
let chartOffset = 0;
let timer;
let returnFocus;

function toast(message) {
  notification.textContent = message;
  clearTimeout(timer);
  timer = setTimeout(() => { notification.textContent = ""; }, 4500);
}
function render() {
  const expanded = new Set([...main.querySelectorAll("details[data-group][open]")]
    .map(group => group.dataset.group));
  const profileButton = document.querySelector("#profile");
  profileButton.hidden = false;
  main.innerHTML = views[tab](state, month, chartOffset);
  drawSavingsChart(main);
  document.querySelector("nav").hidden = false;
  profileButton.textContent = state.profile.name ?
    state.profile.name[0].toLocaleUpperCase("tr") : "◎";
  document.querySelectorAll("nav [data-tab]").forEach(button => {
    button.setAttribute("aria-current", button.dataset.tab === tab ? "page" : "false");
  });
  main.querySelectorAll("[data-partial]").forEach(tick => { tick.indeterminate = true; });
  main.querySelectorAll("details[data-group]").forEach(group => { group.open = expanded.has(group.dataset.group); });
}
function close() {
  modal.hidden = true;
  modal.innerHTML = "";
  document.body.classList.remove("sheet-open");
  if (returnFocus?.isConnected) returnFocus.focus();
}
function sheet(title, html, submit) {
  if (modal.hidden) returnFocus = document.activeElement;
  modal.innerHTML = '<section class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">' +
    '<header><h2 id="sheet-title">' + esc(title) + '</h2>' +
    '<button class="soft" data-action="close" aria-label="Kapat">×</button></header>' +
    html + '<p class="error" role="alert"></p></section>';
  modal.hidden = false;
  document.body.classList.add("sheet-open");
  const form = modal.querySelector("form");
  modal.querySelector("[data-action=close]").focus();
  if (!form) return;
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const button = form.querySelector('[type="submit"]') || form.querySelector("button:last-child");
    const errorElement = modal.querySelector(".error");
    errorElement.textContent = "";
    if (button) button.disabled = true;
    try {
      await submit(new FormData(form));
    } catch (error) {
      errorElement.textContent = error.message;
      errorElement.scrollIntoView({ block: "nearest" });
    } finally {
      if (button) button.disabled = false;
    }
  });
}
async function change(path, body, message) {
  const previous = JSON.stringify(reminderSettings(state));
  state = await changeBudget(path, body);
  render();
  if (message) toast(message);
  if (previous !== JSON.stringify(reminderSettings(state))) {
    await syncAlerts(state).catch(() => toast("Kayıt kaydedildi. Bildirim takvimi eşitlenemedi. İnternet bağlantısını kontrol et."));
  }
}
window.addEventListener("resize", () => { drawSavingsChart(main); });

window.addEventListener("online", () => {
  if (state) syncAlerts(state).catch(console.warn);
});

function profile() {
  sheet("Profil ve hedef", profileForm(state.profile), async data => {
    await change("profile", { name: data.get("name"), target: toCents(data.get("target")) }, "Profil kaydedildi.");
    close();
  });
}

async function notificationSettings() {
  sheet("Bildirimler", '<div class="alert-settings" data-alert-settings>' +
    '<p>Hazırlanıyor…</p></div>');
  const settings = modal.querySelector("[data-alert-settings]");
  try {
    const context = await alertContext();
    if (settings.isConnected) renderAlertSettings(settings, context);
  } catch (error) {
    if (settings.isConnected) settings.textContent = error.message;
  }
}

function renderAlertSettings(settings, context) {
  const enabled = alertsEnabled() && context.subscription;
  const { cards, recurring } = reminderSettings(state);
  const count = cards.length + recurring.length;
  settings.innerHTML = '<p>Hatırlatmalar saat 09.00’da gönderilir.</p>' +
    '<p class="muted">' + (count ? count + " kayıtta hatırlatma açık." :
      "Hatırlatmaları kayıt düzenleme ekranından açabilirsin.") + '</p>' +
    '<p class="muted">Bildirim servisi kayıt adını ve hatırlatma takvimini kullanır. Tutarlar cihazda kalır.</p>' +
    (enabled ? '<button type="button" class="primary full" data-alert="test">Test bildirimi gönder</button>' +
      '<button type="button" class="soft full" data-alert="off">Bildirimleri kapat</button>' :
      '<button type="button" class="primary full" data-alert="on">Bildirimleri aç</button>') +
    '<p class="muted" role="status"></p>';
  const controls = [...settings.querySelectorAll("[data-alert]")];
  for (const button of controls) button.addEventListener("click", async () => {
    const status = settings.querySelector('[role="status"]');
    controls.forEach(control => { control.disabled = true; });
    status.textContent = "İşleniyor…";
    try {
      if (button.dataset.alert === "test") {
        await sendTestAlert();
        status.textContent = "Test bildirimi gönderildi.";
        return;
      }
      if (button.dataset.alert === "on") await enableAlerts(context, state);
      else await disableAlerts(context);
      if (settings.isConnected) renderAlertSettings(settings, context);
    } catch (error) {
      status.textContent = error.name === "NotAllowedError" ? "Bildirim izni verilmedi." : error.message;
    } finally {
      controls.forEach(control => { control.disabled = false; });
    }
  });
}
function editor(entry) {
  const cards = state.entries.filter(row => row.kind === "card");
  const creating = !entry.id;
  sheet(creating ? "Yeni kayıt" : kinds[entry.kind] + " düzenle", entryForm(entry, cards, creating), async data => {
    const row = readEntry(data, entry);
    await change("entries", { entries: [row] });
    close();
    const saved = state.entries.find(item => item.id === row.id);
    toast(saved?.purchaseDate ? monthLabel(saved.month) + " kart giderine eklendi." : "Kayıt kaydedildi.");

  });
  const dateField = modal.querySelector("[data-purchase-date]");
  if (dateField) {
    const date = dateField.querySelector("input");
    const card = date.form.elements.card;
    const monthField = date.form.elements.month.closest("label");
    const showPurchaseDate = () => {
      dateField.hidden = !card.value;
      date.required = Boolean(card.value) && creating;
      monthField.hidden = Boolean(card.value && date.value);
    };
    card.addEventListener("change", showPurchaseDate);
    date.addEventListener("change", showPurchaseDate);
    showPurchaseDate();
  }
  const type = modal.querySelector('[name="kind"]');
  type?.addEventListener("change", () => {
    const draft = Object.fromEntries(new FormData(type.form));
    editor({ title: draft.title, month: draft.month, amount: draft.amount ? toCents(draft.amount) : undefined,
      kind: type.value });
  });
}
function pdf(card) {
  sheet(card.title + " · PDF ekstre", pdfForm(), async data => {
    const { previewPdf } = await import("./pdf-preview.js?v=1.0.2");
    const { rows, digest, month: detected, closingDate, total, bank } = await previewPdf(data.get("pdf"));
    const cards = state.entries.filter(row => row.kind === "card");
    const matching = cards.filter(row => row.bank === bank);
    const selectedCard = !bank || bank === card.bank ? card.id : matching.length === 1 ? matching[0].id : "";
    const context = { label: detected ? monthLabel(detected) : "", totalLabel: total == null ? "" : money(total),
      cards, selectedCard, bank };
    sheet("Ekstre önizleme", importForm(rows, context), async selected => {
      const statementMonth = detected || selected.get("month");
      const destination = cards.find(row => row.id === selected.get("card"));
      if (!destination) throw new Error("Ekstrenin kaydedileceği kartı seçin.");
      const entries = rows.flatMap((row, index) => {
        if (!selected.has("use" + index)) return [];
        const read = name => selected.get(name + index);
        const count = Number(read("total"));
        const step = Number(read("index"));
        return [{
          id: destination.id + "-" + digest + "-" + index, kind: count > 1 ? "installment" : "expense",
          title: read("title"), amount: toCents(read("amount")), month: statementMonth,
          months: count, index: step, category: read("category"), card: destination.id,
          sourceDate: row.date, sourceTitle: row.title,
        }];
      });
      if (!entries.length) throw new Error("En az bir işlem seçin.");
      const status = selected.get("paid");
      const due = total ?? entries.reduce((sum, row) => sum + row.amount, 0);
      const paid = status === "yes" ? due : status === "partial" ? toCents(selected.get("partial")) : 0;
      if (status === "partial" && !(paid > 0 && paid < due)) {
        throw new Error("Kısmi ödeme sıfırdan büyük, ekstre borcundan küçük olmalı.");
      }
      const statement = { card: destination.id, month: statementMonth, total, paid, closingDate, sourceDigest: digest };
      await change("entries", { entries, import: true, statement });
      month = statementMonth;
      chartOffset = 0;
      tab = "banks";
      render();
      toast(destination.title + " ekstresi · " + monthLabel(statementMonth));
      close();
    });
    modal.querySelector('[name="paid"]').addEventListener("change", event => {
      const partial = modal.querySelector("[data-partial-amount]");
      partial.hidden = event.target.value !== "partial";
      partial.querySelector("input").required = !partial.hidden;
    });
  });
}
function changeChartMonth(offset, action) {
  chartOffset += offset;
  render();
  main.querySelector('[data-action="' + action + '"]')?.focus({ preventScroll: true });
}

const actions = {
  profile, close,
  alerts: notificationSettings,
  prev: () => { month = shift(month, -1); chartOffset = 0; render(); },
  next: () => { month = shift(month, 1); chartOffset = 0; render(); },
  "chart-prev": () => changeChartMonth(-1, "chart-prev"),
  "chart-next": () => changeChartMonth(1, "chart-next"),
  "close-month": async () => {
    await change("close-month", { month }, "Ay kapatıldı.");
  },
  "reopen-month": async () => {
    await change("reopen-month", { month }, "Ay yeniden açıldı.");
  },
  add: kind => editor({ kind: kind || "salary", month }),
  edit: key => editor(state.entries.find(row => row.id === key)),
  pdf: key => pdf(state.entries.find(row => row.id === key)),
  statement: key => {
    const card = state.entries.find(row => row.id === key);
    sheet(card.title + " Ekstresi · " + monthLabel(month), bankStatement(state, card, month));
  },
  "delete-statement": async key => {
    const message = monthLabel(month) + " ekstresi ve bu ekstreye kaydedilen ödeme durumu silinsin mi?";
    if (!window.confirm(message)) return;
    await change("delete-statement", { card: key, month }, "Ekstre silindi.");
    close();
  },
  "record-card-payment": key => {
    const card = state.entries.find(row => row.id === key);
    const balance = cardBalance(state, key, month);
    sheet(card.title + " · " + monthLabel(month), cardPaymentForm(balance), async values => {
      const paid = toCents(values.get("paid"));
      if (paid > balance.due) throw new Error("Ödenen tutar o ayın toplam borcunu aşamaz.");
      await change("card-payment", { card: key, month, paid }, "Ödeme kaydedildi.");
      actions.statement(key);
    });
  },
  manual: key => editor({ kind: "expense", month, card: key, title: "Kart harcaması" }),
  delete: async key => {
    if (!window.confirm("Bu kayıt ve ödeme işaretleri silinsin mi?")) return;
    await change("delete", { id: key }, "Kayıt silindi.");
    close();
  },
};
document.querySelector("#profile").addEventListener("click", () => state && profile());
document.addEventListener("click", async event => {
  if (event.target === modal) close();
  const button = event.target.closest("button");
  if (!button || !state) return;
  if (button.dataset.tab) {
    tab = button.dataset.tab;
    render();
    window.scrollTo(0, 0);
  }
  const action = actions[button.dataset.action];
  if (action) {
    try { await action(button.dataset.id); }
    catch (error) { toast(error.message); }
  }
});
document.addEventListener("change", async event => {
  const tick = event.target;
  const card = tick.dataset.cardPayment;
  if (!tick.dataset.payment && !card) return;
  tick.disabled = true;
  try {
    if (card) await change("card-payment", { card, month, paid: tick.checked ? Number(tick.dataset.due) : 0 });
    else await change("payment", { id: tick.dataset.payment, paid: tick.checked });
  }
  catch (error) {
    tick.checked = !tick.checked;
    tick.indeterminate = tick.dataset.partial === "true";
    toast(error.message);
  } finally { tick.disabled = false; }
});
document.addEventListener("keydown", event => {
  if (modal.hidden) return;
  if (event.key === "Escape") close();
  if (event.key !== "Tab") return;
  const controls = [...modal.querySelectorAll("button:not(:disabled), input, select")];
  const first = controls[0];
  const last = controls[controls.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});
async function start() {
  try {
    state = await loadBudget();
    render();
    syncAlerts(state).catch(console.warn);
  } catch {
    main.innerHTML = '<p class="empty">Cihazdaki bütçe deposu açılamadı. Tarayıcı depolama izinlerini kontrol edin.</p>';
  }
}
start();
window.addEventListener("pageshow", event => { if (event.persisted) start(); });
for (const type of ["gesturestart", "gesturechange"]) {
  document.addEventListener(type, event => event.preventDefault(), { passive: false });
}
document.addEventListener("wheel", event => {
  if (event.ctrlKey) event.preventDefault();
}, { passive: false });
if (window.isSecureContext && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(console.warn);
}
