const MONTHS = "ocak şubat mart nisan mayıs haziran temmuz ağustos eylül ekim kasım aralık".split(" ");
const DATE = String.raw`(\d{1,2}[./]\d{2}(?:[./]\d{2,4})?|\d{1,2}\s+(?:${MONTHS.join("|")})\s+\d{4})`;
const MONEY = String.raw`(?:\d{1,3}(?:\.\d{3})+,\d{2}|\d{1,3}(?:,\d{3})+\.\d{2}|\d+[.,]\d{2})`;
const ROW = new RegExp(String.raw`^\s*${DATE}\s+(.+?)\s+([+-]?${MONEY}[+-]?)(?:\s*(?:TL|TRY|₺))?\s*$`, "i");
const PLAN = /\b(\d{1,2})\s*\/\s*(\d{1,2})\s*$/;
const NUMBERED_PLAN = new RegExp(String.raw`\s+${MONEY}\s*[x×]\s*(\d{1,2})\s*=\s*${MONEY}\s+(\d{1,2})\s*\.\s*taksit\s*$`, "i");
const CURRENCY = new RegExp(String.raw`\s+${MONEY}\s+(?:TL|TRY|₺|USD|EUR)\s*$`, "i");
const POINTS = /\s+\d+,\d{3}\s*$/;
const CREDIT = /\biade\b|ödeme teşekkür|ödemeniz|^önceki dönem|^toplam|^ekstre borcu/;
const CLOSING = new RegExp(String.raw`^\s*(?:hesap kesim tarihi|ekstre (?:kesim )?tarihi|hesap özeti tarihi)\s*:?\s*${DATE}\b`, "m");
const BALANCE = new RegExp(String.raw`^\s*dönem borcu(?:nuz)?\s*:?\s*(${MONEY})(?:\s*(?:tl|try|₺))?[^\S\n]*$`, "m");
const cents = value => Number(value.replace(/[.,]/g, ""));
const lower = text => text.toLocaleLowerCase("tr");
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
  "Yapı Kredi": /\byapı kredi\b/,
  "VakıfBank": /\bvakıfbank\b/,
  Halkbank: /\bhalkbank\b/,
};

function issuingBank(text) {
  const header = lower(text.split("\n").slice(0, 10).join("\n"));
  return Object.keys(BANK_HEADERS).find(bank => BANK_HEADERS[bank].test(header)) || null;
}

function splitPlan(line) {
  const match = PLAN.exec(line);
  return match ? [line.slice(0, match.index).trimEnd(), Number(match[1]), Number(match[2])] :
    [line, 1, 1];
}

function parseRow(line) {
  const [charge, current, length] = splitPlan(line.replace(POINTS, ""));
  const match = ROW.exec(charge);
  if (!match) return null;
  const [, date, details, amount] = match;
  if (/[+-]/.test(amount) || CREDIT.test(lower(details)) || !cents(amount)) return null;
  const numbered = NUMBERED_PLAN.exec(details);
  const [description, inline, inlineLength] = splitPlan(details);
  let index = numbered ? Number(numbered[2]) : length > 1 ? current : inline;
  let total = numbered ? Number(numbered[1]) : length > 1 ? length : inlineLength;
  if (!(index >= 1 && index <= total && total <= 120)) [index, total] = [1, 1];
  const title = (numbered ? details.slice(0, numbered.index) : description)
    .replace(CURRENCY, "").replace(/\s+/g, " ").trim().slice(0, 100);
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

export function parseStatement(text) {
  const balance = BALANCE.exec(lower(text));
  const closingDate = statementDate(text);
  return { rows: text.split("\n").map(parseRow).filter(Boolean), closingDate,
    month: closingDate?.slice(0, 7) ?? null, total: balance ? cents(balance[1]) : null, bank: issuingBank(text) };
}
