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
