import assert from "node:assert/strict";
import test from "node:test";
import { pageText, statementPageText } from "../web/pdf-preview.js";
import { parseStatement } from "../web/statement-parser.js";

const columns = [
  ["İŞLEM TARİHİ", "AÇIKLAMA", "TUTAR", "TAKSİT BİLGİSİ", "MAXİPUAN"],
  ["", "BİR ÖNCEKİ HESAP ÖZETİ BAKİYENİZ", "30.949,10"],
  ["27/11/2026", "MAĞAZA A", "1.836,03", "5/6 taksidi (11.016,19)"],
  ["01/12/2026", "MAĞAZA B", "333,33", "2/6 taksidi (1.999,99)"],
  ["06/11/2026", "4206 HESAPTAN AKTARIM", "-12.380,40"],
  ["11/11/2026", "MAĞAZA C", "444,34", "1/6 taksidi (2.666,02)"],
  ["11/11/2026", "MAĞAZA D", "69,90"],
  ["24/11/2026", "MAĞAZA E", "2.875,67", "1/6 taksidi (17.254,00)"],
  ["05/12/2026", "KKDS PRİM TAHSİLATI FZ:0.00 VR/FN:0.00", "438,97"],
  ["05/12/2026", "FAİZ TUTARI FZ:691.07 VR/FN:207.32", "898,39"],
  ["", "AYLIK TAKSİTLİ BORÇ TOPLAMI: 5.489,37"],
  ["", "KALAN TAKSİTLİ BORÇ TOPLAMI: 19.769,38"],
  ["", "TOPLAM", "25.465,33 TL", "", "0,00 TL"],
];

function assertStatement(result) {
  assert.equal(result.bank, "İş Bankası");
  assert.equal(result.total, 2546533);
  assert.deepEqual(result.rows.map(({ amount, index, total }) => [amount, index, total]), [
    [183603, 5, 6], [33333, 2, 6], [44434, 1, 6], [6990, 1, 1],
    [287567, 1, 6], [43897, 1, 1], [89839, 1, 1],
  ]);
  assert.equal(result.rows.filter(row => row.total > 1).reduce((sum, row) => sum + row.amount, 0), 548937);
}

test("the Maxipuan table keeps ordinary purchases, installments, fees and interest", () => {
  assertStatement(parseStatement(columns.map(row => row.filter(Boolean).join(" ")).join("\n")));
});

test("the PDF reader reconstructs visual transaction rows from column-ordered text items", () => {
  const positions = [10, 100, 370, 480, 625];
  const items = positions.flatMap((x, column) => columns.flatMap((row, index) => {
    const str = row[column];
    return str ? [{ str, width: str.length * 4, transform: [1, 0, 0, 1, x, 500 - index * 12], hasEOL: true }] : [];
  }));
  assert.equal(parseStatement(pageText(items)).rows.length, 0);
  assertStatement(parseStatement(statementPageText(items)));
});

test("Maxipuan rows accept wrapped amounts and installment descriptions without using points as charges", () => {
  const text = [
    "TUTAR TAKSİT BİLGİSİ MAXİPUAN",
    "27/11/2026 MAĞAZA A",
    "1.836,03",
    "05/06 taksidi (11.016,19) 0,00 TL",
    "01/12/2026 MAĞAZA B 333,33 0,00",
    "02/12/2026 123 MARKET 900,00",
    "03/12/2026 NORMAL HARCAMA 12,00",
  ].join("\n");
  assert.deepEqual(parseStatement(text).rows.map(({ amount, index, total }) => [amount, index, total]), [
    [183603, 5, 6], [33333, 1, 1], [90000, 1, 1], [1200, 1, 1],
  ]);
});

test("inline World installment descriptions still use their dedicated format", () => {
  const text = "20 Haziran 2026 MAĞAZA A 2.004,99 TL’lik işlemin 6 / 6 taksidi 334,17";
  const [row] = parseStatement(text).rows;
  assert.equal(row.title, "MAĞAZA A");
  assert.deepEqual([row.amount, row.index, row.total], [33417, 6, 6]);
});
