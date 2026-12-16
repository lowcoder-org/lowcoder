import { processCurlData } from "util/curlUtils";

const EMPTY_PAIR = [{ key: "", value: "" }];
const EMPTY_FORM_ROW = [{ key: "", value: "", type: "text" }];

describe("processCurlData", () => {
  it("returns null for missing input", () => {
    expect(processCurlData(null)).toBeNull();
    expect(processCurlData(undefined)).toBeNull();
  });

  describe("minimal command", () => {
    it("defaults to GET with an empty url, one empty header row and param row, and no body", () => {
      expect(processCurlData({})).toEqual({
        method: "GET",
        url: "",
        headers: EMPTY_PAIR,
        params: EMPTY_PAIR,
        bodyType: "none",
        body: "",
        bodyFormData: EMPTY_FORM_ROW,
      });
    });

    it("keeps the method and url", () => {
      const result = processCurlData({ method: "DELETE", url: "https://api.example.com/items/1" });
      expect(result).toMatchObject({ method: "DELETE", url: "https://api.example.com/items/1" });
    });
  });

  describe("headers and params", () => {
    it("turns objects into key/value rows in insertion order", () => {
      const result = processCurlData({ header: { Accept: "text/html", "X-Id": "7" }, params: { page: "2", q: "a b" } });
      expect(result?.headers).toEqual([
        { key: "Accept", value: "text/html" },
        { key: "X-Id", value: "7" },
      ]);
      expect(result?.params).toEqual([
        { key: "page", value: "2" },
        { key: "q", value: "a b" },
      ]);
    });

    it("an empty header object gives no rows (not the single empty row)", () => {
      const result = processCurlData({ header: {}, params: {} });
      expect(result?.headers).toEqual([]);
      expect(result?.params).toEqual([]);
    });
  });

  describe("body type from Content-Type", () => {
    const withBody = (contentType: string | undefined, body: unknown, headerName = "Content-Type") =>
      processCurlData({ header: contentType ? { [headerName]: contentType } : undefined, body });

    it.each([
      ["application/json", "application/json"],
      ["text/plain", "text/plain"],
      ["text/html", "text/plain"],
      ["text/xml", "text/plain"],
      ["application/xml", "text/plain"],
      ["application/x-www-form-urlencoded", "application/x-www-form-urlencoded"],
      ["multipart/form-data", "multipart/form-data"],
    ])("%s selects body type %s", (contentType, expected) => {
      expect(withBody(contentType, "x=1")?.bodyType).toBe(expected);
    });

    it("ignores charset and boundary parameters, and letter case", () => {
      expect(withBody("Application/JSON; charset=UTF-8", "{}")?.bodyType).toBe("application/json");
      expect(withBody("multipart/form-data; boundary=----abc", "x")?.bodyType).toBe("multipart/form-data");
      expect(withBody("  text/plain ;x=y", "x")?.bodyType).toBe("text/plain");
    });

    it("falls back to text/plain for an unknown content type", () => {
      expect(withBody("application/octet-stream", "x")?.bodyType).toBe("text/plain");
    });

    it("reads a lower-case content-type header too", () => {
      expect(withBody("application/json", "{}", "content-type")?.bodyType).toBe("application/json");
    });

    it("prefers the capitalised header when both exist", () => {
      const result = processCurlData({ header: { "Content-Type": "application/json", "content-type": "text/plain" }, body: "{}" });
      expect(result?.bodyType).toBe("application/json");
    });
  });

  describe("body type inferred without a Content-Type", () => {
    it("is application/json for an object body", () => {
      expect(processCurlData({ body: { a: 1 } })?.bodyType).toBe("application/json");
    });

    it("is text/plain for a string body", () => {
      expect(processCurlData({ body: "raw text" })?.bodyType).toBe("text/plain");
    });

    it("is text/plain for a number body (it is not an object)", () => {
      expect(processCurlData({ body: 5 })?.bodyType).toBe("text/plain");
    });
  });

  describe("body content", () => {
    it("pretty-prints an object body with two spaces", () => {
      const result = processCurlData({ header: { "Content-Type": "application/json" }, body: { a: 1, b: [2] } });
      expect(result?.body).toBe('{\n  "a": 1,\n  "b": [\n    2\n  ]\n}');
    });

    it("keeps a string body exactly, including a JSON string", () => {
      expect(processCurlData({ header: { "Content-Type": "application/json" }, body: '{"a":1}' })?.body).toBe('{"a":1}');
    });

    it("keeps a non-string scalar body as it is", () => {
      expect(processCurlData({ body: 5 })?.body).toBe(5);
    });

    it("reads `data` when `body` is absent", () => {
      const result = processCurlData({ data: "from data" });
      expect(result).toMatchObject({ body: "from data", bodyType: "text/plain" });
    });

    it("prefers `body` over `data`, even a falsy body", () => {
      expect(processCurlData({ body: "b", data: "d" })?.body).toBe("b");
      const emptyBody = processCurlData({ body: "", data: "d" });
      expect(emptyBody).toMatchObject({ bodyType: "none", body: "" }); // an empty body wins and means "no body"
    });

    it("treats an empty string and undefined as no body", () => {
      expect(processCurlData({ body: "" })).toMatchObject({ bodyType: "none", body: "" });
      expect(processCurlData({ body: undefined })).toMatchObject({ bodyType: "none", body: "" });
    });

    it("treats a zero or false body as a real body", () => {
      expect(processCurlData({ body: 0 })).toMatchObject({ bodyType: "text/plain", body: 0 });
    });
  });

  describe("url-encoded form bodies", () => {
    const FORM = { "Content-Type": "application/x-www-form-urlencoded" };

    it("splits a raw encoded string into rows and leaves the plain body empty", () => {
      const result = processCurlData({ header: FORM, body: "a=1&b=two%20words&c=x+y" });
      expect(result?.bodyType).toBe("application/x-www-form-urlencoded");
      expect(result?.body).toBe("");
      expect(result?.bodyFormData).toEqual([
        { key: "a", value: "1", type: "text" },
        { key: "b", value: "two words", type: "text" },
        { key: "c", value: "x y", type: "text" },
      ]);
    });

    it("keeps a repeated key as separate rows", () => {
      const result = processCurlData({ header: FORM, body: "t=1&t=2" });
      expect(result?.bodyFormData).toEqual([
        { key: "t", value: "1", type: "text" },
        { key: "t", value: "2", type: "text" },
      ]);
    });

    it("decodes the values of an already parsed object, turning plus signs into spaces", () => {
      const result = processCurlData({ header: FORM, body: { name: "Ann+Lee", city: "Z%C3%BCrich", n: 5 } });
      expect(result?.body).toBe("");
      expect(result?.bodyFormData).toEqual([
        { key: "name", value: "Ann Lee", type: "text" },
        { key: "city", value: "Zürich", type: "text" },
        { key: "n", value: "5", type: "text" },
      ]);
    });

    it("falls back to one empty row for an empty object body", () => {
      expect(processCurlData({ header: FORM, body: {} })?.bodyFormData).toEqual(EMPTY_FORM_ROW);
    });

    it("falls back to one empty row, and warns, when a value cannot be decoded", () => {
      const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
      const result = processCurlData({ header: FORM, body: { broken: "100%" } });
      expect(result?.bodyFormData).toEqual(EMPTY_FORM_ROW);
      expect(warn).toHaveBeenCalledWith("Failed to parse URL-encoded data:", expect.any(URIError));
    });

    it("a null body with a form content type gives one empty row (null is not an empty string, so the body is read)", () => {
      expect(processCurlData({ header: FORM, body: null })).toMatchObject({ bodyType: "application/x-www-form-urlencoded", bodyFormData: EMPTY_FORM_ROW });
    });

    it("a non-string, non-object body (a number) gives one empty row", () => {
      expect(processCurlData({ header: FORM, body: 5 })?.bodyFormData).toEqual(EMPTY_FORM_ROW);
    });

    it("other body types keep the single empty form row", () => {
      expect(processCurlData({ header: { "Content-Type": "application/json" }, body: { a: 1 } })?.bodyFormData).toEqual(EMPTY_FORM_ROW);
    });
  });
});
