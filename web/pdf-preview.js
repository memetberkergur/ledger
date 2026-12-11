import { parseStatement } from "./statement-parser.js?v=1.0.2";

const MAX_BYTES = 12 * 1024 * 1024;
const STATEMENT_GLYPHS = {
  1: "İ", 2: "ö", 4: "Ğ", 5: "ş", 6: "ö", 7: "Ö", 8: "Ö", 23: "Ş", 24: "Ü",
};

function decodeStatementFont(text) {
  // Some statements omit the Unicode map for their embedded Turkish glyphs.
  if (!text.includes("D\u0006nem Borcu")) return text;
  return text.replace(/[\u0001-\u0008\u0017\u0018]/g,
    glyph => STATEMENT_GLYPHS[glyph.charCodeAt(0)] || glyph);
}

function contentKey(bytes) {
  let hash = 0xcbf29ce484222325n;
  for (const byte of bytes) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  return hash.toString(16).padStart(16, "0");
}

export function pageText(items) {
  const lines = [];
  let row = "";
  let previous;
  for (const item of items) {
    if (!item.str && !item.hasEOL) continue;
    if (previous && item.str) {
      const delta = Math.abs(item.transform[5] - previous.transform[5]);
      const gap = item.transform[4] - previous.transform[4] - previous.width;
      if (delta > 2) {
        lines.push(row);
        row = "";
      } else if (gap > 2 && !/\s$/.test(row) && !/^\s/.test(item.str)) {
        row += " ";
      }
    }
    row += item.str;
    if (item.hasEOL) {
      lines.push(row);
      row = "";
      previous = undefined;
    } else {
      previous = item;
    }
  }
  if (row) lines.push(row);
  return lines.join("\n");
}

export async function previewPdf(file) {
  if (!file?.size || file.size > MAX_BYTES) throw new Error("En fazla 12 MB boyutunda bir PDF seçin.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") throw new Error("Geçerli bir PDF seçin.");
  const digest = contentKey(bytes);
  const pdfjs = await import("./vendor/pdfjs/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdfjs/pdf.worker.mjs", import.meta.url).href;
  const task = pdfjs.getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: false });
  const pages = [];
  try {
    const document = await task.promise;
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      pages.push(pageText(content.items));
      page.cleanup();
    }
  } catch {
    throw new Error("PDF okunamadı. Dosyanın şifre korumasını ve içeriğini kontrol edin.");
  } finally {
    await task.destroy();
  }
  const result = parseStatement(decodeStatementFont(pages.join("\n\f\n")));
  if (!result.rows.length) throw new Error("İşlem satırı bulunamadı. Metin seçilebilen bir PDF deneyin.");
  return { ...result, digest };
}
