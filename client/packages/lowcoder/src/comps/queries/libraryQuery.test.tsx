import { QUERY_EXECUTION_ERROR, QUERY_EXECUTION_OK } from "../../constants/queryConstants";
import { LibraryQuery } from "./libraryQuery";

async function runLibraryScript(script: string, inputs: Record<string, string> = {}) {
  const comp = new LibraryQuery({
    value: {
      libraryQueryDSL: { query: { compType: "js", comp: { script } } },
      inputs,
    } as any,
  });
  const view = comp.getView() as (props: { args?: Record<string, unknown> }) => Promise<unknown>;
  const result = await view({ args: {} });
  console.log("input:", { script, inputs }, "result:", result);
  return result;
}

test("a Query Library JavaScript query can await at the top level, with its inputs", async () => {
  const result = await runLibraryScript("const v = await Promise.resolve(base); return v + '!'", {
    base: "forty-two",
  });
  expect(result).toMatchObject({ success: true, data: "forty-two!", code: QUERY_EXECUTION_OK });
});

test("a rejection a Query Library script awaits fails the query with its message", async () => {
  const result = await runLibraryScript('await Promise.reject(new Error("refused on purpose"))');
  expect(result).toMatchObject({
    success: false,
    data: "",
    code: QUERY_EXECUTION_ERROR,
    message: "refused on purpose",
  });
});
