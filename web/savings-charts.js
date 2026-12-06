import { money, monthLabel, savingMonth, shift } from "./model.js?v=1.0.2";

export function monthlyDifferences(state, selectedMonth, firstOffset = -1) {
  return Array.from({ length: 12 }, (_, index) => {
    const month = shift(selectedMonth, firstOffset + index);
    const { expenses, net } = savingMonth(state, month);
    return { month, expenses, net };
  });
}

export function savingsChart(state, month, compact = false) {
  const rows = monthlyDifferences(state, month, compact ? -5 : -1);
  const label = rows.map(row => monthLabel(row.month) + " gider " + money(row.expenses) + ", fark " + money(row.net)).join(". ");
  const navigation = compact ? "" : '<div class="chart-navigation">' +
    '<button class="soft" data-action="chart-prev" aria-label="Grafiği bir ay geri kaydır">‹</button>' +
    '<span>' + monthLabel(rows[0].month) + ' – ' + monthLabel(rows.at(-1).month) + '</span>' +
    '<button class="soft" data-action="chart-next" aria-label="Grafiği bir ay ileri kaydır">›</button></div>';
  return '<div class="savings-chart' + (compact ? ' dashboard-chart' : '') + '">' + navigation +
    '<canvas role="img" aria-label="12 aylık gider ve birikim farkı. ' +
    label + '" data-savings-chart=\'' + JSON.stringify(rows) + '\'' +
    (compact ? ' data-compact-chart' : '') + '></canvas></div>';
}

const axisMoney = new Intl.NumberFormat("tr-TR", {
  style: "currency", currency: "TRY", notation: "compact", maximumFractionDigits: 1,
});

export function drawSavingsChart(root) {
  const canvas = root.querySelector("[data-savings-chart]");
  if (!canvas?.clientWidth) return;
  const context = canvas.getContext("2d");
  if (!context) return;

  const rows = JSON.parse(canvas.dataset.savingsChart);
  const compact = canvas.hasAttribute("data-compact-chart");
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const scale = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  context.scale(scale, scale);

  const series = ["expenses", "net"];
  const values = rows.flatMap(row => series.map(key => row[key]));
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const top = compact ? 6 : 12;
  const bottom = height - (compact ? 18 : 24);
  const ticks = compact ? [0] : [...new Set([high, 0, low])];
  context.fillStyle = compact ? "#d1e1d8" : "#58685e";
  context.font = (compact ? "9px" : "10px") + " system-ui";
  context.textBaseline = "middle";
  const left = compact ? 12 : Math.max(...ticks.map(value => context.measureText(axisMoney.format(value / 100)).width)) + 8;
  const right = width - 12;
  const x = index => left + index * (right - left) / (rows.length - 1);
  const y = value => high === low ? (top + bottom) / 2 : top + (high - value) / (high - low) * (bottom - top);

  for (const value of ticks) {
    const position = y(value);
    if (value && Math.abs(position - y(0)) < 13) continue;
    context.strokeStyle = compact ? "#527262" : value ? "#e8ede7" : "#b8c7bb";
    context.beginPath();
    context.moveTo(left, position);
    context.lineTo(right, position);
    context.stroke();
    if (!compact) context.fillText(axisMoney.format(value / 100), 0, position);
  }
  context.textAlign = "center";
  rows.forEach((row, index) => {
    if (compact && index !== 0 && index !== 5 && index !== 11) return;
    const name = monthLabel(row.month).split(" ")[0].slice(0, 3);
    context.fillText(name, x(index), height - 8);
  });

  const colors = getComputedStyle(canvas);
  context.lineJoin = "round";
  for (const key of series) {
    context.strokeStyle = colors.getPropertyValue("--chart-" + key).trim();
    context.lineWidth = key === "net" ? 2 : 1.5;
    context.beginPath();
    context.moveTo(x(0), y(rows[0][key]));
    for (let index = 1; index < rows.length; index++) {
      context.lineTo(x(index), y(rows[index][key]));
    }
    context.stroke();
  }
  if (compact) {
    context.fillStyle = colors.getPropertyValue("--chart-net").trim();
    context.beginPath();
    context.arc(x(5), y(rows[5].net), 3, 0, Math.PI * 2);
    context.fill();
  }
}
