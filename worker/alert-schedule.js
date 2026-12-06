const DAY_MS = 86_400_000;
const REMINDER_HOUR = 9;

export function normalizeDays(days) {
  if (!Array.isArray(days) || days.length > 31 ||
      days.some(day => !Number.isInteger(day) || day < 1 || day > 31)) {
    throw new TypeError("Hesap kesim günleri geçersiz.");
  }
  return [...new Set(days)].sort((a, b) => a - b);
}

function formatter(zone) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, year: "numeric", month: "numeric", day: "numeric",
    hour: "numeric", minute: "numeric", hourCycle: "h23",
  });
}

export function validTimeZone(zone) {
  try {
    return typeof zone === "string" && zone.length <= 80 && !!formatter(zone);
  } catch {
    return false;
  }
}

function parts(format, timestamp) {
  return Object.fromEntries(format.formatToParts(timestamp)
    .filter(part => part.type !== "literal")
    .map(part => [part.type, Number(part.value)]));
}

function atLocalHour(format, year, month, day) {
  const desired = Date.UTC(year, month - 1, day, REMINDER_HOUR);
  let time = desired;
  // Re-evaluate the offset at the candidate time, which can fall after a DST transition.
  for (let pass = 0; pass < 2; pass++) {
    const local = parts(format, time);
    const shown = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);
    time += desired - shown;
  }
  return time;
}

export function nextReminder(days, zone, after) {
  if (days.length === 0) return null;
  const format = formatter(zone);
  const { year, month } = parts(format, after);
  for (const offset of [0, 1]) {
    const first = new Date(Date.UTC(year, month - 1 + offset, 1));
    const y = first.getUTCFullYear();
    const m = first.getUTCMonth() + 1;
    const last = new Date(Date.UTC(y, m, 1) - DAY_MS).getUTCDate();
    const upcoming = days.map(day => atLocalHour(format, y, m, Math.min(day, last)))
      .filter(time => time > after);
    if (upcoming.length) return Math.min(...upcoming);
  }
  return null;
}

const CLOSING_LEADS = [10, 3, 1];

function monthlyDate(period, day, offset) {
  const [year, month] = period.split("-").map(Number);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1, Math.min(last, day) + offset));
}

function monthAt(year, month, offset) {
  return new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 7);
}

function closingText(name, lead) {
  return name + " hesap kesimine " + lead + " gün kaldı.";
}

const recurringLabels = { salary: "maaş günü", income: "ek gelir günü", fixed: "ödeme günü" };

function recurringText({ name, kind, lead }) {
  return name + " · " + recurringLabels[kind] + (lead ? " için " + lead + " gün kaldı." : " bugün.");
}

export function nextNotification(settings, after) {
  if (settings.days) {
    const at = nextReminder(settings.days, settings.zone, after);
    return at === null ? null : { at };
  }
  const format = formatter(settings.zone);
  const { year, month } = parts(format, after);
  const periods = [0, 1, 2].map(offset => monthAt(year, month, offset));
  let earliest = Infinity;
  const messages = new Set();

  function consider(period, day, offset, message) {
    const date = monthlyDate(period, day, offset);
    const at = atLocalHour(format, date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
    if (at <= after || at > earliest) return;
    if (at < earliest) messages.clear();
    earliest = at;
    messages.add(message);
  }

  for (const card of settings.cards) {
    for (const period of periods) {
      for (const lead of CLOSING_LEADS) {
        consider(period, card.day, -lead, closingText(card.name, lead));
      }
    }
    for (const period of card.unpaidMonths) {
      consider(period, card.day, card.paymentDays - 1, card.name + " kartının son ödeme günü yarın.");
    }
  }

  for (const item of settings.recurring) {
    const [startYear, startMonth] = item.start.split("-").map(Number);
    const eligible = item.start > periods[0] ?
      [item.start, monthAt(startYear, startMonth, 1)] : periods;
    for (const period of eligible) {
      if (!item.end || period <= item.end) {
        consider(period, item.day, -item.lead, recurringText(item));
      }
    }
  }

  if (!messages.size) return null;
  const lines = [...messages].slice(0, 4);
  if (messages.size > lines.length) lines.push("+" + (messages.size - lines.length) + " hatırlatma daha");
  return { at: earliest, body: lines.join("\n") };
}
