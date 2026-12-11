const MONTHS = "ocak şubat mart nisan mayıs haziran temmuz ağustos eylül ekim kasım aralık".split(" ");
const DATE = String.raw`(\d{1,2}[./]\d{2}(?:[./]\d{2,4})?|\d{1,2}\s+(?:${MONTHS.join("|")})\s+\d{4})`;
const MONEY = String.raw`(?:\d{1,3}(?:\.\d{3})+,\d{2}|\d{1,3}(?:,\d{3})+\.\d{2}|\d+[.,]\d{2})`;
const ROW = new RegExp(String.raw`^\s*${DATE}\s+(.+?)\s+([+-]?${MONEY}[+-]?)(?:\s*(?:TL|TRY|₺))?\s*$`, "i");
const ROW_START = new RegExp(String.raw`^\s*${DATE}\s+[^+\d]`, "iu");
const FULL_ROW_DATE = new RegExp(String.raw`^\s*(?:\d{1,2}[./]\d{2}[./]\d{2,4}|\d{1,2}\s+(?:${MONTHS.join("|")})\s+\d{4})(?=\s|$)`, "iu");
const PLAN = /(?<![\d./])(?:\btaks[iİı]t\s*:?\s*)?\(?\s*(\d{1,3})\s*\/\s*(\d{1,3})\s*\)?(?:\s*\.?\s*taks[iİı]t(?:[iİı])?)?\s*$/i;
const WORLD_PLAN = new RegExp(String.raw`${MONEY}\s*TL\s*['’‘ʼ]?\s*l[iıİ]k\s+[iıİ][şs]lem[iıİ]n\s+(\d{1,3})\s*/\s*(\d{1,3})\s*\.?\s*taks[iıİ]d[iıİ]\b`, "iu");
const WORLD_ROW = new RegExp(String.raw`^\s*${DATE}\s+(.+?)\s+([+-]?${MONEY}[+-]?)(?:\s*(?:TL|TRY|₺))?(?:\s+${MONEY}\s*/\s*\d{1,3})?(?:\s+\d+(?:[.,]\d{1,3})?)?\s*$`, "iu");
const ISBANK_PLAN = new RegExp(String.raw`\s*(\d{1,3})\s*/\s*(\d{1,3})\s+taks[iıİ]d[iıİ](?:\s*\(\s*${MONEY}\s*(?:TL)?\s*\))?`, "iu");
const ISBANK_ROW = new RegExp(String.raw`^\s*${DATE}\s+(.+?)\s+([+-]?${MONEY}[+-]?)(?:\s*(?:TL|TRY|₺))?(?:\s+\d+(?:[.,]\d+)?(?:\s*(?:TL|TRY|₺))?)?\s*$`, "iu");
const ISBANK_TOTAL = new RegExp(String.raw`^[^\S\n]*toplam\s+(${MONEY})\s*tl(?:[^\S\n]+${MONEY}\s*tl)?[^\S\n]*$`, "gm");
const NUMBERED_PLAN = new RegExp(String.raw`\s+${MONEY}\s*[x×]\s*(\d{1,2})\s*=\s*${MONEY}\s+(\d{1,2})\s*\.\s*taksit\s*$`, "i");
const CURRENCY = new RegExp(String.raw`\s+${MONEY}\s+(?:TL|TRY|₺|USD|EUR)\s*$`, "i");
const POINTS = /\s+\d+,\d{3}\s*$/;
const CREDIT = /\biade\b|ödeme teşekkür|ödemeniz|^önceki dönem|^toplam|^ekstre borcu/;
const CLOSING = new RegExp(String.raw`^\s*(?:hesap kesim tarihi|ekstre (?:kesim )?tarihi|hesap özeti tarihi)\s*:?\s*${DATE}\b`, "m");
const BALANCE = new RegExp(String.raw`^\s*dönem borcu(?:nuz)?\s*:?\s*(${MONEY})(?:\s*(?:tl|try|₺))?[^\S\n]*$`, "m");
const cents = value => Number(value.replace(/[.,]/g, ""));
const lower = text => text.toLocaleLowerCase("tr");
export const isMaxipuanTable = text => /taksit\s+bilgisi\s*maxipuan/.test(lower(text).replace(/ı/g, "i"));
const CATEGORY_WORDS = {
  Market: ["market", "migros", "carrefour", "a101", "bim", "bım"],
  Ulaşım: ["otopark", "uber", "shell", "petrol"],
  "Yeme içme": ["restoran", "kahve", "yemek", "cafe"],
  Fatura: ["telekom", "vodafone", "turkcell", "enerji"],
};
const BANK_HEADERS = {
  Enpara: /\benpara\b/,
  "Garanti BBVA": /\bgaranti\b/,
  QNB: /\bqnb\b/,
  "Ziraat Bankası": /\bziraat bankası\b/,
  "İş Bankası": /\biş bankası\b/,
  Akbank: /\bakbank\b/,
  "Yapı Kredi": /\byap[ıi]\s*kredi\b|\bworldcard\b/,
  "VakıfBank": /\bvakıfbank\b/,
  Halkbank: /\bhalkbank\b/,
};

function issuingBank(text) {
  const header = lower(text.split("\n").slice(0, 10).join("\n"));
  return Object.keys(BANK_HEADERS).find(bank => BANK_HEADERS[bank].test(header)) || null;
}

function splitPlan(line) {
  const match = PLAN.exec(line);
  if (!match) return [line, 1, 1];
  const index = Number(match[1]);
  const total = Number(match[2]);
  return index >= 1 && index <= total && total <= 120 && total > 1
    ? [line.slice(0, match.index).trimEnd(), index, total] : [line, 1, 1];
}

export const statementMerchant = name => lower(splitPlan(name)[0]).replace(/\s+/g, "").replace(/[().]/g, "");

function parseRow(line) {
  const [charge, current, length] = splitPlan(line.replace(POINTS, ""));
  const match = ROW.exec(charge);
  if (!match) return null;
  const [, date, details, amount] = match;
  const numbered = NUMBERED_PLAN.exec(details);
  const [description, inline, inlineLength] = splitPlan(details);
  let index = numbered ? Number(numbered[2]) : length > 1 ? current : inline;
  let total = numbered ? Number(numbered[1]) : length > 1 ? length : inlineLength;
  if (!(index >= 1 && index <= total && total <= 120)) [index, total] = [1, 1];
  const descriptionText = numbered ? details.slice(0, numbered.index) : description;
  return transaction(date, descriptionText, amount, index, total);
}

function transaction(date, details, amount, index, total) {
  if (/[+-]/.test(amount) || CREDIT.test(lower(details)) || !cents(amount)) return null;
  const title = details.replace(CURRENCY, "").replace(/\s+/g, " ").trim().slice(0, 100);
  const category = Object.keys(CATEGORY_WORDS).find(name =>
    CATEGORY_WORDS[name].some(term => lower(title).includes(term))) || "Diğer giderler";
  return title ? { date, title, category, amount: cents(amount), index, total } : null;
}

function statementDate(text) {
  const date = CLOSING.exec(lower(text))?.[1];
  if (!date) return null;
  const [day, month, year] = date.split(/[./\s]+/);
  const number = MONTHS.includes(month) ? MONTHS.indexOf(month) + 1 : Number(month);
  return year && number >= 1 && number <= 12
    ? (year.length === 2 ? "20" + year : year) + "-" + String(number).padStart(2, "0") + "-" + day.padStart(2, "0")
    : null;
}

export const statementMonth = text => statementDate(text)?.slice(0, 7) ?? null;

function worldTransaction(line) {
  const plan = WORLD_PLAN.exec(line);
  if (!plan) return null;
  const index = Number(plan[1]);
  const total = Number(plan[2]);
  if (index < 1 || index > total || total < 2 || total > 120) return null;
  const columns = WORLD_ROW.exec(line.replace(plan[0], " "));
  if (!columns) return null;
  const [, date, details, amount] = columns;
  return transaction(date, details, amount, index, total);
}

function isBankTransaction(line, allowPlain = false) {
  const plan = ISBANK_PLAN.exec(line);
  if (!plan && !allowPlain) return null;
  const columns = ISBANK_ROW.exec(plan ? line.replace(plan[0], " ") : line);
  if (!columns) return null;
  const [, date, details, amount] = columns;
  const index = Number(plan?.[1] ?? 1);
  const total = Number(plan?.[2] ?? 1);
  if (index < 1 || index > total || total > 120) return null;
  return transaction(date, details, amount, index, total);
}

function splitIsBankRow(lines, index, maxipuan) {
  const line = lines[index];
  if (!FULL_ROW_DATE.test(line) && !ROW_START.test(line)) return null;
  let combined = line;
  let result = isBankTransaction(line, maxipuan);
  let consumed = 0;
  for (let offset = 1; offset <= 2; offset++) {
    const next = lines[index + offset];
    if (!next?.trim() || next.includes("\f") || FULL_ROW_DATE.test(next)) break;
    const plan = ISBANK_PLAN.test(next);
    if (ROW_START.test(next) && !plan) break;
    if (!plan && (result || !maxipuan || !/^\s*[+-]?\d/.test(next))) break;
    combined += " " + next.trim();
    const row = isBankTransaction(combined, maxipuan);
    if (row && (plan || !result)) {
      result = row;
      consumed = offset;
    }
    if (plan) break;
  }
  return result ? { row: result, consumed } : null;
}

function transactionRows(text, maxipuan) {
  const lines = text.split("\n");
  const rows = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const next = lines[index + 1];
    const world = worldTransaction(line);
    if (world) {
      rows.push(world);
      continue;
    }
    const wrappedWorld = next && !line.includes("\f") && !next.includes("\f") &&
      !ROW_START.test(next) && WORLD_PLAN.test(next) ? worldTransaction(line + " " + next) : null;
    if (wrappedWorld) {
      rows.push(wrappedWorld);
      index++;
      continue;
    }
    const isBank = splitIsBankRow(lines, index, maxipuan);
    if (isBank) {
      rows.push(isBank.row);
      index += isBank.consumed;
      continue;
    }
    const row = parseRow(line);
    if (!next || !line.trim() || line.includes("\f") || next.includes("\f")) {
      if (row) rows.push(row);
      continue;
    }
    const [prefix, , total] = splitPlan(next);
    const continuation = total > 1 && !prefix.trim();
    if (row && row.total === 1 && continuation) {
      const combined = parseRow(line.replace(POINTS, "") + " " + next);
      if (combined?.total > 1) {
        rows.push(combined);
        index++;
        continue;
      }
    }
    if (!row && !ROW_START.test(next)) {
      // Some PDF extractors move the amount column onto the next line as well.
      const combined = /^\s*\(?[+\d]/.test(next) ? parseRow(line + " " + next) : null;
      if (combined?.total > 1) {
        rows.push(combined);
        index++;
        continue;
      }
    }
    if (row) rows.push(row);
  }
  return rows;
}

export function parseStatement(text) {
  const normalized = lower(text);
  const maxipuan = isMaxipuanTable(text);
  const balance = BALANCE.exec(normalized);
  const tableTotals = maxipuan ? [...normalized.matchAll(ISBANK_TOTAL)] : [];
  const total = balance?.[1] ?? (tableTotals.length === 1 ? tableTotals[0][1] : null);
  const closingDate = statementDate(text);
  return { rows: transactionRows(text, maxipuan), closingDate,
    month: closingDate?.slice(0, 7) ?? null, total: total ? cents(total) : null,
    bank: issuingBank(text) || (maxipuan ? "İş Bankası" : null) };
}
