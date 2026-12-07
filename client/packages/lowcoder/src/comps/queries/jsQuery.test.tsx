import { evalAndReduce } from "comps/utils";
import { QUERY_EXECUTION_ERROR, QUERY_EXECUTION_OK } from "../../constants/queryConstants";
import { JSQuery } from "./jsQuery";

async function runScript(script: string) {
  const comp = evalAndReduce(new JSQuery({ value: { script } }));
  const result = await comp.getView()({ args: {} });
  console.log("input:", script, "result:", result);
  return result;
}

test("a JavaScript query can await at the top level", async () => {
  const result = await runScript("const v = await Promise.resolve(21); return v * 2");
  expect(result).toMatchObject({ success: true, data: 42, code: QUERY_EXECUTION_OK });
});

test("a rejection a JavaScript query awaits fails the query with its message", async () => {
  const result = await runScript('await Promise.reject(new Error("refused on purpose"))');
  expect(result).toMatchObject({
    success: false,
    data: "",
    code: QUERY_EXECUTION_ERROR,
    message: "refused on purpose",
  });
});

test("a JavaScript query without await gives its value as before", async () => {
  const result = await runScript("return 1 + 1");
  expect(result).toMatchObject({ success: true, data: 2, code: QUERY_EXECUTION_OK });
});
