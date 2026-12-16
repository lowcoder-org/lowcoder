import { ThemeType } from "api/commonSettingApi";
import { trans } from "i18n";
import { registerRestorer } from "test/teardown.test.helpers";
import { makeTheme, makeThemeDetail } from "test/settingTheme/settingTheme.test.helpers";
import {
  exportThemeAsJSONFile,
  parseThemeImport,
  prepareImportedTheme,
  readThemeFile,
  resolveUniqueThemeName,
  THEME_EXPORT_TYPE,
  THEME_EXPORT_VERSION,
} from "./themeImportExport";

// file-saver writes through the browser's download machinery, which jsdom does not have. The factory reads the variable lazily.
let mockSaveAs: jest.Mock;
jest.mock("file-saver", () => ({ saveAs: (...args: unknown[]) => mockSaveAs(...args) }));

const NOW = 1750000000000;
const GREEN = makeTheme("t-green", "Green", { primary: "#079968" });
const IMPORT_SUFFIX = trans("theme.importSuffix");

const readBlobText = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });

const jsonFile = (content: string, name = "theme.json") => new File([content], name, { type: "application/json" });

beforeEach(() => {
  mockSaveAs = jest.fn();
});

describe("parseThemeImport", () => {
  it("accepts the export envelope and returns the wrapped theme", () => {
    const envelope = { version: THEME_EXPORT_VERSION, type: THEME_EXPORT_TYPE, theme: GREEN };
    expect(parseThemeImport(JSON.stringify(envelope))).toEqual(GREEN);
  });

  it("accepts a raw theme object that has a name and a theme body", () => {
    expect(parseThemeImport(JSON.stringify(GREEN))).toEqual(GREEN);
  });

  it("falls back to the raw form when the envelope type matches but its theme is not a theme", () => {
    // the object itself is a theme (name + theme body) although `type` claims to be an envelope with a bad payload
    const rawWithEnvelopeType = { ...GREEN, type: THEME_EXPORT_TYPE };
    expect(parseThemeImport(JSON.stringify(rawWithEnvelopeType))).toEqual(rawWithEnvelopeType);
  });

  it("rejects text that is not JSON with the parse error", () => {
    expect(() => parseThemeImport("{not json")).toThrow(trans("theme.importParseError"));
  });

  it.each([["null"], ["42"], ['"a string"']])("rejects the non-object JSON %s with the format error", (content) => {
    expect(() => parseThemeImport(content)).toThrow(trans("theme.importFormatError"));
  });

  it.each([
    ["an object without a name", { theme: makeThemeDetail() }],
    ["a theme whose name is not a string", { name: 7, theme: makeThemeDetail() }],
    ["a theme whose body is missing", { name: "No body" }],
    ["a theme whose body is null", { name: "Null body", theme: null }],
    ["an envelope around a broken theme", { type: THEME_EXPORT_TYPE, theme: { name: "x" } }],
    ["an envelope whose theme is null", { type: THEME_EXPORT_TYPE, theme: null }],
  ])("rejects %s with the format error", (_label, payload) => {
    expect(() => parseThemeImport(JSON.stringify(payload))).toThrow(trans("theme.importFormatError"));
  });
});

describe("resolveUniqueThemeName", () => {
  it("returns the trimmed name when it is free", () => {
    expect(resolveUniqueThemeName("  Brand  ", new Set(["Other"]))).toBe("Brand");
  });

  it("rejects an empty or blank name", () => {
    expect(() => resolveUniqueThemeName("   ", new Set())).toThrow(trans("theme.importNameRequired"));
    expect(() => resolveUniqueThemeName("", new Set())).toThrow(trans("theme.importNameRequired"));
  });

  it("appends the import suffix when the name is taken", () => {
    expect(resolveUniqueThemeName("Brand", new Set(["Brand"]))).toBe(`Brand${IMPORT_SUFFIX}`);
  });

  it("numbers the candidate from 1 while the suffixed name is taken too", () => {
    const taken = new Set(["Brand", `Brand${IMPORT_SUFFIX}`]);
    expect(resolveUniqueThemeName("Brand", taken)).toBe(`Brand${IMPORT_SUFFIX}1`);
  });

  it("skips every taken number and returns the first free one", () => {
    const taken = new Set(["Brand", `Brand${IMPORT_SUFFIX}`, `Brand${IMPORT_SUFFIX}1`, `Brand${IMPORT_SUFFIX}2`]);
    expect(resolveUniqueThemeName("Brand", taken)).toBe(`Brand${IMPORT_SUFFIX}3`);
  });

  it("compares the trimmed name, so a padded duplicate still collides", () => {
    expect(resolveUniqueThemeName(" Brand ", new Set(["Brand"]))).toBe(`Brand${IMPORT_SUFFIX}`);
  });
});

describe("prepareImportedTheme", () => {
  beforeEach(() => {
    const spy = jest.spyOn(Date, "now").mockReturnValue(NOW);
    registerRestorer(() => spy.mockRestore());
  });

  it("keeps the source name and body, and stamps a fresh id and the current time", () => {
    const prepared = prepareImportedTheme(GREEN, [makeTheme("other", "Other")]);
    expect(prepared.name).toBe("Green");
    expect(prepared.theme).toBe(GREEN.theme);
    expect(prepared.updateTime).toBe(NOW);
    expect(prepared.id).toEqual(expect.any(String));
    expect(prepared.id).not.toBe(GREEN.id);
  });

  it("renames the import when an existing theme already has its name", () => {
    const prepared = prepareImportedTheme(GREEN, [GREEN]);
    expect(prepared.name).toBe(`Green${IMPORT_SUFFIX}`);
  });

  it("uses the fallback name for a source without a name", () => {
    const nameless = { ...GREEN, name: "" } as ThemeType;
    expect(prepareImportedTheme(nameless, [], "from-file").name).toBe("from-file");
  });

  it("uses the default import name when neither the source nor the file gives one", () => {
    const nameless = { ...GREEN, name: "" } as ThemeType;
    expect(prepareImportedTheme(nameless, []).name).toBe(trans("theme.importDefaultName"));
  });

  it("throws the required-name error when the only candidate is blank", () => {
    const blank = { ...GREEN, name: "   " } as ThemeType;
    expect(() => prepareImportedTheme(blank, [], "  ")).toThrow(trans("theme.importNameRequired"));
  });
});

describe("exportThemeAsJSONFile", () => {
  it("downloads <name>.json holding the versioned envelope of the theme", async () => {
    exportThemeAsJSONFile(GREEN);
    // the json branch of saveDataAsFile has no await before saveAs, so the download is requested by the time the call returns
    expect(mockSaveAs).toHaveBeenCalledTimes(1);
    const [blob, filename] = mockSaveAs.mock.calls[0];
    expect(filename).toBe("Green.json");
    expect(JSON.parse(await readBlobText(blob))).toEqual({
      version: THEME_EXPORT_VERSION,
      type: THEME_EXPORT_TYPE,
      theme: GREEN,
    });
  });

  it("round-trips: what is exported parses back to the same theme", async () => {
    exportThemeAsJSONFile(GREEN);
    const text = await readBlobText(mockSaveAs.mock.calls[0][0]);
    expect(parseThemeImport(text)).toEqual(GREEN);
  });
});

describe("readThemeFile", () => {
  it("resolves with the theme of a valid file", async () => {
    await expect(readThemeFile(jsonFile(JSON.stringify(GREEN)))).resolves.toEqual(GREEN);
  });

  it("rejects an empty file with the file error", async () => {
    await expect(readThemeFile(jsonFile(""))).rejects.toThrow(trans("theme.importFileError"));
  });

  it("rejects a file with broken JSON with the parse error", async () => {
    await expect(readThemeFile(jsonFile("{oops"))).rejects.toThrow(trans("theme.importParseError"));
  });

  it("rejects a file with the wrong shape with the format error", async () => {
    await expect(readThemeFile(jsonFile(JSON.stringify({ hello: "world" })))).rejects.toThrow(trans("theme.importFormatError"));
  });

  it("rejects with the file error when the reader fails", async () => {
    const original = FileReader.prototype.readAsText;
    FileReader.prototype.readAsText = function (this: FileReader) {
      // the reader reports an error instead of loading
      setTimeout(() => this.onerror?.(new ProgressEvent("error") as ProgressEvent<FileReader>), 0);
    };
    registerRestorer(() => {
      FileReader.prototype.readAsText = original;
    });
    await expect(readThemeFile(jsonFile("{}"))).rejects.toThrow(trans("theme.importFileError"));
  });
});
