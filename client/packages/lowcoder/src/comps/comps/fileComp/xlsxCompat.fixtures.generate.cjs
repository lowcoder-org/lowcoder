/* eslint-disable */
// Reproducible generator of the fixtures read by xlsxCompat.test.tsx.
//
//   node xlsxCompat.fixtures.generate.cjs
//
// Run it from any directory; it writes into ./xlsxCompat.fixtures next to this file, using the `xlsx` package that
// is installed in the workspace. Every cell value is spelled out below (no Date objects, no clock, no locale), so
// the workbook content is the same on every run. The generated files are committed: the golden file
// xlsxCompat.golden.json was recorded against them, so regenerate only to understand how a fixture came about.
const fs = require("node:fs");
const path = require("node:path");
const XLSX = require("xlsx");

const OUT_DIR = path.join(__dirname, "xlsxCompat.fixtures");
const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf]);

// Excel serial numbers: 44747 is 2022-07-05, 44514.5 is 2021-11-14 12:00.
const SERIAL_2022_07_05 = 44747;
const SERIAL_2021_11_14_NOON = 44514.5;

function writeText(name, text, withBom) {
  const body = Buffer.from(text, "utf8");
  fs.writeFileSync(path.join(OUT_DIR, name), withBom ? Buffer.concat([UTF8_BOM, body]) : body);
}

function writeWorkbook(name, wb) {
  fs.writeFileSync(path.join(OUT_DIR, name), XLSX.write(wb, { bookType: "xlsx", type: "buffer" }));
}

/** Builds a sheet from rows of cells; a cell is a string, a number or {v, t, z} (value, type, number format). */
function sheetOf(rows) {
  const ws = {};
  let maxCol = 0;
  rows.forEach((row, r) => {
    row.forEach((cell, c) => {
      const d = typeof cell === "object" && cell !== null ? cell : { v: cell };
      const t = d.t ?? (typeof d.v === "number" ? "n" : "s");
      ws[XLSX.utils.encode_cell({ r, c })] = d.z ? { t, v: d.v, z: d.z } : { t, v: d.v };
      maxCol = Math.max(maxCol, c);
    });
  });
  ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length - 1, c: maxCol } });
  return ws;
}

fs.mkdirSync(OUT_DIR, { recursive: true });

// 1. UTF-8 text with non-ASCII characters and an apostrophe.
writeText(
  "utf8.csv",
  [
    "name,city,note",
    "Zoë O'Brien,Zürich,naïve café",
    "Łukasz Żółć,Kraków,日本語のテキスト",
    'Renée,São Paulo,"quoted, comma"',
  ].join("\n") + "\n",
  false
);

// 2. The same kind of CSV with a UTF-8 byte order mark.
writeText("bom.csv", ["id,label", "1,alpha", "2,beta", "3,gamma ü"].join("\n") + "\n", true);

// 3. Semicolon delimited CSV.
writeText("semicolon.csv", ["id;name;price", "1;apple;1,50", "2;pear;2,25", "3;plum;0,99"].join("\n") + "\n", false);

// 4. A workbook with two sheets: only the first one is read.
{
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    sheetOf([["id", "name"], [1, "first sheet row 1"], [2, "first sheet row 2"]]),
    "First"
  );
  XLSX.utils.book_append_sheet(wb, sheetOf([["other", "column"], ["second", "sheet"]]), "Second");
  writeWorkbook("twosheets.xlsx", wb);
}

// 5. Dates, numbers above 2^53 stored as text, percent and currency formats (read with raw: false).
{
  const wb = XLSX.utils.book_new();
  const ws = sheetOf([
    ["kind", "value"],
    ["date mdy", { v: SERIAL_2022_07_05, z: "m/d/yyyy" }],
    ["date iso", { v: SERIAL_2022_07_05, z: "yyyy-mm-dd" }],
    ["date and time", { v: SERIAL_2021_11_14_NOON, z: "m/d/yyyy h:mm" }],
    ["time only", { v: 0.75, z: "h:mm AM/PM" }],
    ["integer", 42],
    ["float", 3.14159265358979],
    ["above 2^53 as text", "9007199254740993"],
    ["above 2^53 as number", 9007199254740993],
    ["percent", { v: 0.256, z: "0.0%" }],
    ["currency usd", { v: 1234.5, z: "$#,##0.00" }],
    ["currency eur", { v: -99.9, z: "[$EUR] #,##0.00" }],
    ["thousands", { v: 1234567.891, z: "#,##0.00" }],
    ["scientific", { v: 0.000012345, z: "0.00E+00" }],
    ["leading zeros text", "007"],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, "Formats");
  writeWorkbook("formats.xlsx", wb);
}

// 6. A header-only file, as CSV and as workbook.
writeText("headeronly.csv", "id,name,department\n", false);
{
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheetOf([["id", "name", "department"]]), "Header");
  writeWorkbook("headeronly.xlsx", wb);
}

// 7. An empty file.
fs.writeFileSync(path.join(OUT_DIR, "empty.csv"), Buffer.alloc(0));

console.log("fixtures written to " + OUT_DIR + " with xlsx " + XLSX.version);
