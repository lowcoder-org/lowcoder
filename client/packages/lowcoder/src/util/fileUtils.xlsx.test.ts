import { saveAs } from "file-saver";
import * as XLSX from "xlsx";
import { saveDataAsFile } from "./fileUtils";
const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

/**
 * Write round trip of the SheetJS `xlsx` package behind `saveDataAsFile`: the Blob handed to file-saver's `saveAs` is
 * read back and compared with fileUtils.xlsx.golden.json, recorded on xlsx 0.18.5 with
 *   XLSX_RECORD_GOLDEN=1 npx jest src/util/fileUtils.xlsx.test.ts
 * and required to stay identical on the 0.20.x release that replaces it. A difference needs a decision by the owner:
 * do not re-record the golden file to make the test pass.
 */

jest.mock("file-saver", () => ({ saveAs: jest.fn() }));

const GOLDEN_FILE = join(__dirname, "fileUtils.xlsx.golden.json");
const RECORD_ENV = "XLSX_RECORD_GOLDEN";
const recording = process.env[RECORD_ENV] === "1";

const ROWS = [
  { id: 1, name: "Zoë O'Brien", city: "Zürich", active: true, score: 3.5 },
  { id: 2, name: "Łukasz, \"the\" tester", city: "Kraków", active: false, score: -7 },
  { id: 3, name: "日本語", city: "", active: true, score: 0 },
];
const CSV_TEXT = "id,name\n1,alpha\n2,béta\n";

interface Case {
  label: string;
  params: Parameters<typeof saveDataAsFile>[0];
  /** how the captured Blob is read back */
  readAs: "xlsx" | "text";
}

const CASES: Case[] = [
  { label: "xlsx from array data", params: { data: ROWS, filename: "report.xlsx", fileType: "xlsx" }, readAs: "xlsx" },
  { label: "csv comma from array data", params: { data: ROWS, filename: "report.csv", fileType: "csv" }, readAs: "text" },
  {
    label: "csv semicolon from array data",
    params: { data: ROWS, filename: "report.csv", fileType: "csv", delimiter: ";" },
    readAs: "text",
  },
  { label: "csv from string data", params: { data: CSV_TEXT, filename: "text.csv", fileType: "csv" }, readAs: "text" },
  { label: "xlsx from string data", params: { data: CSV_TEXT, filename: "text.xlsx", fileType: "xlsx" }, readAs: "xlsx" },
];

function readBlob(blob: Blob, as: "arraybuffer" | "text"): Promise<any> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    if (as === "text") {
      reader.readAsText(blob);
    } else {
      reader.readAsArrayBuffer(blob);
    }
  });
}

async function runCase(c: Case) {
  const saveAsMock = saveAs as unknown as jest.Mock;
  saveAsMock.mockClear();
  await saveDataAsFile(c.params);
  expect(saveAsMock).toHaveBeenCalledTimes(1);
  const [blob, filename, options] = saveAsMock.mock.calls[0];
  const result: Record<string, unknown> = { filename, options, blobType: blob.type };
  if (c.readAs === "xlsx") {
    const wb = XLSX.read(await readBlob(blob, "arraybuffer"), { type: "array" });
    result.sheetNames = wb.SheetNames;
    result.rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
  } else {
    result.text = await readBlob(blob, "text");
  }
  console.log(`[fileUtils.xlsx] input ${c.label}: ${JSON.stringify(c.params)}\n  result: ${JSON.stringify(result)}`);
  return JSON.parse(JSON.stringify(result));
}

describe("saveDataAsFile with xlsx and csv (golden results of xlsx 0.18.5)", () => {
  const golden: Record<string, unknown> = {};
  const recorded: Record<string, unknown> = {};

  beforeAll(() => {
    if (!recording) {
      Object.assign(golden, JSON.parse(readFileSync(GOLDEN_FILE, "utf8")));
    }
  });

  afterAll(() => {
    if (recording) {
      writeFileSync(GOLDEN_FILE, JSON.stringify(recorded, null, 2) + "\n");
      console.log(`[fileUtils.xlsx] ${RECORD_ENV}=1: golden file recorded at ${GOLDEN_FILE}`);
    }
  });

  test.each(CASES)("$label", async (c) => {
    const result = await runCase(c);
    if (recording) {
      recorded[c.label] = result;
      return;
    }
    console.log(`[fileUtils.xlsx] golden for ${c.label}: ${JSON.stringify(golden[c.label])}`);
    expect({ label: c.label, result }).toEqual({ label: c.label, result: golden[c.label] });
  });

  test("the golden file holds exactly the cases of this test", () => {
    if (recording) {
      return;
    }
    expect(Object.keys(golden).sort()).toEqual(CASES.map((c) => c.label).sort());
  });

  test("xlsx written from array data reads back as the same rows and the file name as sheet name", async () => {
    const result: any = await runCase(CASES[0]);
    expect(result.sheetNames).toEqual(["report.xlsx"]);
    expect(result.rows).toEqual(ROWS.map((r) => ({ ...r })));
  });
});
