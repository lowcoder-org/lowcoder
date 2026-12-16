import { sql } from "@codemirror/lang-sql";
import { SQLCompletionSource } from "./sqlCompletionSource";
import { contextFor, labelsOf, optionNamed, syncResult } from "test/codeEditor/codeEditor.test.helpers";

const META = { users: "table", user_id: "column" };

function complete(docWithCursor: string, source = new SQLCompletionSource(), explicit = false) {
  const { context } = contextFor(docWithCursor, { extensions: sql(), explicit });
  const result = syncResult(source.completionSource(context));
  console.log("[sqlCompletionSource]", JSON.stringify(docWithCursor), "->", labelsOf(result).slice(0, 5));
  return result;
}

describe("SQLCompletionSource", () => {
  it("offers upper-cased SQL keywords for the word before the cursor, starting at the word", () => {
    const result = complete("sel");
    expect(result?.from).toBe(0);
    const select = optionNamed(result, "SELECT");
    expect(select.detail).toBe("keyword");
    expect(labelsOf(result)).not.toContain("select");
  });

  it("boosts the priority words above the other keywords", () => {
    const result = complete("sel");
    expect(optionNamed(result, "SELECT").boost).toBe(2);
    expect(optionNamed(result, "CURSOR").boost).toBe(-1);
  });

  it("completes inside a longer statement from the start of the current word", () => {
    const result = complete("select * from wh");
    expect(result?.from).toBe("select * from ".length);
    expect(labelsOf(result)).toContain("WHERE");
  });

  it("adds the meta data names with their kind as the detail", () => {
    const source = new SQLCompletionSource();
    source.metaData = META;
    const result = complete("select us", source);
    expect(optionNamed(result, "users")).toMatchObject({ detail: "table", boost: -1 });
    expect(optionNamed(result, "user_id")).toMatchObject({ detail: "column", boost: -1 });
  });

  it("offers no meta data names when none were supplied", () => {
    expect(labelsOf(complete("select us"))).not.toContain("users");
  });

  it("answers nothing when the cursor is not after a word", () => {
    expect(complete("select ")).toBeNull();
    expect(complete("")).toBeNull();
  });

  it("answers nothing inside a {{ }} binding, where the javascript completion works", () => {
    expect(complete("select {{sel")).toBeNull();
    expect(complete("select {{sel|}} from t")).toBeNull();
  });

  it("completes again after the binding is closed", () => {
    const result = complete("select {{a}} fro");
    expect(labelsOf(result)).toContain("FROM");
  });

  it("answers nothing for a Function editor (isFunction), where every position is javascript", () => {
    const source = new SQLCompletionSource();
    source.setIsFunction(true);
    expect(complete("sel", source)).toBeNull();
  });

  it("answers nothing inside a string literal or a comment", () => {
    expect(complete("select 'sel")).toBeNull(); // an unterminated quote is already a String node
    expect(complete("select 'sel|'")).toBeNull();
    expect(complete("-- sel")).toBeNull();
    expect(complete("/* sel */", undefined, true)).toBeNull();
  });

  it("answers nothing right after a dot, where the member of a table is meant", () => {
    expect(complete("users.")).toBeNull();
  });

  it("still completes keywords for a plain word next to a dotted name", () => {
    expect(labelsOf(complete("select users.id, wh"))).toContain("WHERE");
  });

  // COV-DEF-752: the "." is listed in the ifNotIn node names, but only the bare "users." position is covered
  describe("member of a dotted name", () => {
    let result: ReturnType<typeof complete>;
    beforeEach(() => {
      result = complete("users.na");
    });
    it("COV-DEF-752 precondition: the bare dot is suppressed, and a plain word is still completed", () => {
      expect(complete("users.")).toBeNull();
      expect(labelsOf(complete("users na"))).toContain("NATURAL");
    });
    it.failing("COV-DEF-752 answers nothing while a member name is typed after the dot", () => {
      expect(result).toBeNull();
    });
  });

    it("COV-DEF-751 precondition: offers real keywords", () => {
    expect(labelsOf(complete("sel")).length).toBeGreaterThan(50);
  });

  // COV-DEF-751: the keyword table contains an empty word, so every result carries a blank-labelled completion (plans/coverage-defects.md)
  describe("blank completion", () => {
    let labels: string[];
    beforeEach(() => {
      labels = labelsOf(complete("sel"));
    });
    it.failing("COV-DEF-751 offers no completion with an empty label", () => {
      expect(labels.filter((label) => label === "")).toEqual([]);
    });
  });
});
