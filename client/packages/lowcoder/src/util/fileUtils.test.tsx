import { render, screen } from "@testing-library/react";
import { default as App } from "antd/es/app"; // the copy GlobalInstances reads its context from
import type { RcFile } from "antd/es/upload/interface";
import { saveAs } from "file-saver";
import * as XLSX from "xlsx";
import GlobalInstances from "lowcoder-design/src/components/GlobalInstances";
import { stubMatchMedia } from "test/browser.test.helpers";
import { beforeImgUpload, getBase64, saveDataAsFile } from "util/fileUtils";

jest.mock("file-saver", () => ({ saveAs: jest.fn() }));

const saveAsMock = saveAs as unknown as jest.Mock;
const AUTO_BOM = { autoBom: true };
const MAX_IMAGE_BYTES = 300 * 1024;

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

function readBytes(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

const savedBlob = () => saveAsMock.mock.calls[0][0] as Blob;

describe("getBase64", () => {
  it("hands the file to the callback as a data url", async () => {
    const file = new Blob(["hello"], { type: "text/plain" });
    const url = await new Promise<string>((resolve) => getBase64(file, resolve));
    expect(url).toBe("data:text/plain;base64,aGVsbG8=");
  });

  it("calls the callback once the file is read, not before", async () => {
    const callback = jest.fn();
    const done = new Promise<void>((resolve) => callback.mockImplementation(() => resolve()));
    getBase64(new Blob(["x"], { type: "text/plain" }), callback);
    expect(callback).not.toHaveBeenCalled();
    await done;
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith("data:text/plain;base64,eA==");
  });
});

describe("beforeImgUpload", () => {
  beforeEach(() => {
    stubMatchMedia(false);
    render(
      <App>
        <GlobalInstances />
      </App>
    );
  });

  const file = (type: string, bytes: number) => ({ type, size: bytes }) as RcFile;

  it.each(["image/jpeg", "image/png"])("accepts a small %s without a message", (type) => {
    expect(beforeImgUpload(file(type, 1024))).toBe(true);
    expect(screen.queryByText(/Supports only|must not exceed/)).not.toBeInTheDocument();
  });

  it("accepts an image of exactly 300 KB", () => {
    expect(beforeImgUpload(file("image/png", MAX_IMAGE_BYTES))).toBe(true);
    expect(screen.queryByText(/must not exceed/)).not.toBeInTheDocument();
  });

  it("rejects an image one byte over 300 KB and tells why", async () => {
    expect(beforeImgUpload(file("image/png", MAX_IMAGE_BYTES + 1))).toBe(false);
    expect(await screen.findByText("Image size must not exceed 300kb")).toBeInTheDocument();
  });

  it.each(["image/gif", "image/webp", "application/pdf", ""])("rejects the type %p and names the allowed ones", async (type) => {
    expect(beforeImgUpload(file(type, 10))).toBe(false);
    expect(await screen.findByText("Supports only JPG/PNG image types")).toBeInTheDocument();
  });

  it("reports the type problem, not the size, for a big file of the wrong type", async () => {
    expect(beforeImgUpload(file("image/gif", MAX_IMAGE_BYTES * 10))).toBe(false);
    expect(await screen.findByText("Supports only JPG/PNG image types")).toBeInTheDocument();
    expect(screen.queryByText(/must not exceed/)).not.toBeInTheDocument();
  });
});

describe("saveDataAsFile", () => {
  beforeEach(() => saveAsMock.mockClear());

  it("saves a url as it is, without building a blob", async () => {
    await saveDataAsFile({ data: "https://files.example/report.pdf", filename: "report.pdf", fileType: "pdf", dataType: "url" });
    expect(saveAsMock).toHaveBeenCalledTimes(1);
    expect(saveAsMock).toHaveBeenCalledWith("https://files.example/report.pdf", "report.pdf", AUTO_BOM);
  });

  describe("base64 data", () => {
    it("decodes the data into the file with the type of the file type", async () => {
      await saveDataAsFile({ data: "aGVsbG8gd29ybGQ=", filename: "hello.txt", fileType: "txt", dataType: "base64" });
      expect(saveAsMock).toHaveBeenCalledWith(expect.any(Blob), "hello.txt", AUTO_BOM);
      expect(savedBlob().type).toBe("text/plain;charset=utf-16");
      expect(await readBlob(savedBlob())).toBe("hello world");
    });

    it("takes the type from the file name when the file type is 'empty'", async () => {
      await saveDataAsFile({ data: "e30=", filename: "data.json", fileType: "empty", dataType: "base64" });
      expect(savedBlob().type).toBe("application/json;charset=utf-16");
      expect(await readBlob(savedBlob())).toBe("{}");
    });

    it("takes the type from the file name when the file type is not a known type", async () => {
      await saveDataAsFile({ data: "e30=", filename: "image.png", fileType: "not-a-type", dataType: "base64" });
      expect(savedBlob().type).toBe("image/png;charset=utf-16");
    });

    it("an unknown file type wins over nothing: a known one is kept even if the name says otherwise", async () => {
      await saveDataAsFile({ data: "e30=", filename: "image.png", fileType: "json", dataType: "base64" });
      expect(savedBlob().type).toBe("application/json;charset=utf-16");
    });
  });

  describe("text and json", () => {
    it("serializes an object as JSON for a json file", async () => {
      await saveDataAsFile({ data: { a: 1, b: [true] }, filename: "d.json", fileType: "json" });
      expect(savedBlob().type).toBe("application/json;charset=utf-16");
      expect(await readBlob(savedBlob())).toBe('{"a":1,"b":[true]}');
    });

    it("serializes an array as JSON for a json file", async () => {
      await saveDataAsFile({ data: [1, 2], filename: "d.json", fileType: "json" });
      expect(await readBlob(savedBlob())).toBe("[1,2]");
    });

    it("writes a string as it is, for json and for txt", async () => {
      await saveDataAsFile({ data: '{"already":"json"}', filename: "d.json", fileType: "json" });
      expect(await readBlob(savedBlob())).toBe('{"already":"json"}');
      saveAsMock.mockClear();
      await saveDataAsFile({ data: "plain text", filename: "d.txt", fileType: "txt" });
      expect(savedBlob().type).toBe("text/plain;charset=utf-16");
      expect(await readBlob(savedBlob())).toBe("plain text");
    });

    it("serializes an object for a txt file too", async () => {
      await saveDataAsFile({ data: { k: "v" }, filename: "d.txt", fileType: "txt" });
      expect(await readBlob(savedBlob())).toBe('{"k":"v"}');
    });

    it("hands the file name and the byte order mark option to the saver", async () => {
      await saveDataAsFile({ data: "x", filename: "named.txt", fileType: "txt" });
      expect(saveAsMock).toHaveBeenCalledWith(expect.any(Blob), "named.txt", AUTO_BOM);
    });
  });

  describe("other file types", () => {
    it("writes the data unchanged with the type of the file type", async () => {
      await saveDataAsFile({ data: "<b>x</b>", filename: "page.html", fileType: "html" });
      expect(savedBlob().type).toBe("text/html;charset=utf-16");
      expect(await readBlob(savedBlob())).toBe("<b>x</b>");
    });

    it("uses the extension of the file name for the type when the file type is 'empty'", async () => {
      await saveDataAsFile({ data: "a,b", filename: "table.csv", fileType: "empty" });
      expect(savedBlob().type).toBe("text/csv;charset=utf-16");
    });

    it("uses the last extension of a name with several dots", async () => {
      await saveDataAsFile({ data: "x", filename: "archive.tar.json", fileType: "empty" });
      expect(savedBlob().type).toBe("application/json;charset=utf-16");
    });

    it("does not stringify data for a file type that is neither text nor spreadsheet", async () => {
      await saveDataAsFile({ data: "raw", filename: "a.md", fileType: "md" });
      expect(await readBlob(savedBlob())).toBe("raw");
    });
  });

  describe("spreadsheets", () => {
    it("writes array data as csv text with a header row", async () => {
      await saveDataAsFile({ data: [{ a: 1, b: "x" }, { a: 2, b: "y" }], filename: "t.csv", fileType: "csv" });
      expect(savedBlob().type).toBe("text/csv;charset=utf-16");
      expect(await readBlob(savedBlob())).toBe("a,b\n1,x\n2,y");
    });

    it("uses the given delimiter for csv", async () => {
      await saveDataAsFile({ data: [{ a: 1, b: "x" }], filename: "t.csv", fileType: "csv", delimiter: ";" });
      expect(await readBlob(savedBlob())).toBe("a;b\n1;x");
    });

    it("ignores the delimiter for xlsx", async () => {
      await saveDataAsFile({ data: [{ a: 1 }], filename: "t.xlsx", fileType: "xlsx", delimiter: ";" });
      expect(savedBlob().type).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=utf-16");
      expect(savedBlob().size).toBeGreaterThan(0);
      const workbook = XLSX.read(await readBytes(savedBlob()), { type: "array" });
      expect(workbook.SheetNames).toHaveLength(1);
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      expect(sheet["A1"].v).toBe("a");
      expect(sheet["A2"].v).toBe(1);
      expect(Object.keys(sheet).filter((key) => !key.startsWith("!"))).toEqual(["A1", "A2"]);
    });
  });
});
