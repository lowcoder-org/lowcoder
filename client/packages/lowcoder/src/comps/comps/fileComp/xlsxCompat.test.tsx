import { resolveParsedValue } from "./fileComp";
import mime from "mime";
const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

global.TextDecoder = require("util").TextDecoder;

/**
 * Compatibility test for the SheetJS `xlsx` package behind `resolveParsedValue`.
 *
 * The fixtures in ./xlsxCompat.fixtures are made by xlsxCompat.fixtures.generate.cjs. The expected results are in
 * xlsxCompat.golden.json, recorded on xlsx 0.18.5 with
 *   XLSX_RECORD_GOLDEN=1 npx jest src/comps/comps/fileComp/xlsxCompat.test.tsx
 * and must stay identical on the 0.20.x release that replaces it. A difference is a behaviour change of the parser
 * that needs a decision by the owner: do not re-record the golden file to make the test pass.
 *
 * Limit: the test compares what the fixtures produce, it does not prove that a malicious file is rejected
 * (xlsxVersion.test.ts guards the installed version for that).
 */

const FIXTURE_DIR = join(__dirname, "xlsxCompat.fixtures");
const GOLDEN_FILE = join(__dirname, "xlsxCompat.golden.json");
const RECORD_ENV = "XLSX_RECORD_GOLDEN";
const recording = process.env[RECORD_ENV] === "1";

const FIXTURES = [
  "utf8.csv",
  "bom.csv",
  "semicolon.csv",
  "twosheets.xlsx",
  "formats.xlsx",
  "headeronly.csv",
  "headeronly.xlsx",
  "empty.csv",
];

function toArrayBuffer(buf: Buffer) {
  const ab = new ArrayBuffer(buf.length);
  new Uint8Array(ab).set(buf);
  return ab;
}

/** Same shape as the UploadFile the file component hands to resolveParsedValue (see fileComp.test.tsx). */
function fixtureFile(name: string) {
  const path = join(FIXTURE_DIR, name);
  const bytes: Buffer = readFileSync(path);
  return {
    bytes,
    file: {
      originFileObj: {
        arrayBuffer: () => Promise.resolve(toArrayBuffer(bytes)),
        type: mime.getType(path.substring(path.lastIndexOf("."))),
      },
    },
  };
}

/** JSON round trip, so that the golden file holds exactly what a JSON serialisation of the result holds. */
function normalise(value: unknown) {
  return JSON.parse(JSON.stringify(value === undefined ? null : value));
}

async function parseAll() {
  const parsed: Record<string, unknown> = {};
  for (const name of FIXTURES) {
    const { bytes, file } = fixtureFile(name);
    const [result] = await resolveParsedValue([file as any]);
    parsed[name] = normalise(result);
    console.log(
      `[xlsxCompat] input ${name} (${bytes.length} bytes, type ${file.originFileObj.type}) -> ${JSON.stringify(
        parsed[name]
      )}`
    );
  }
  return parsed;
}

describe("resolveParsedValue against the golden results of xlsx 0.18.5", () => {
  test("every fixture parses to its golden value", async () => {
    const parsed = await parseAll();
    if (recording) {
      writeFileSync(GOLDEN_FILE, JSON.stringify(parsed, null, 2) + "\n");
      console.log(`[xlsxCompat] ${RECORD_ENV}=1: golden file recorded at ${GOLDEN_FILE}`);
      return;
    }
    const golden = JSON.parse(readFileSync(GOLDEN_FILE, "utf8"));
    expect(Object.keys(golden).sort()).toEqual([...FIXTURES].sort());
    for (const name of FIXTURES) {
      console.log(`[xlsxCompat] compare ${name}\n  golden: ${JSON.stringify(golden[name])}\n  parsed: ${JSON.stringify(parsed[name])}`);
      expect({ name, value: parsed[name] }).toEqual({ name, value: golden[name] });
    }
  });

  test("only the first sheet of a workbook is read", async () => {
    const { file } = fixtureFile("twosheets.xlsx");
    const [rows] = (await resolveParsedValue([file as any])) as any[][];
    console.log(`[xlsxCompat] twosheets.xlsx rows: ${JSON.stringify(rows)}`);
    expect(rows).toHaveLength(2);
    expect(Object.keys(rows[0]).sort()).toEqual(["id", "name"]);
  });

  test("non-ASCII text and an apostrophe survive the CSV parse", async () => {
    const { file } = fixtureFile("utf8.csv");
    const [rows] = (await resolveParsedValue([file as any])) as any[][];
    console.log(`[xlsxCompat] utf8.csv rows: ${JSON.stringify(rows)}`);
    expect(rows[0].name).toBe("Zoë O'Brien");
    expect(rows[1].note).toBe("日本語のテキスト");
  });

  test("a byte order mark does not end up in the first column name", async () => {
    const { file } = fixtureFile("bom.csv");
    const [rows] = (await resolveParsedValue([file as any])) as any[][];
    console.log(`[xlsxCompat] bom.csv rows: ${JSON.stringify(rows)}`);
    expect(Object.keys(rows[0])).toEqual(["id", "label"]);
  });
});
