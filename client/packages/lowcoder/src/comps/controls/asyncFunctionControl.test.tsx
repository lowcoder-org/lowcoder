import { evalAndReduce } from "comps/utils";
import { AsyncFunctionControl, FunctionControl, TransformerCodeControl } from "./codeControl";

const AWAIT_SCRIPT = "const v = await Promise.resolve(41); return v + 1";

async function callControl(
  Control: typeof FunctionControl,
  script: string
): Promise<{ returnedPromise: boolean; value?: unknown; error?: Error }> {
  const comp = evalAndReduce(new Control({ value: script }));
  let returnedPromise = false;
  try {
    const returned = comp.getView()({});
    returnedPromise = returned instanceof Promise;
    const value = await returned;
    console.log("input:", script, "result:", { returnedPromise, value });
    return { returnedPromise, value };
  } catch (error) {
    console.log("input:", script, "result:", { returnedPromise, error: String(error) });
    return { returnedPromise, error: error as Error };
  }
}

test("AsyncFunctionControl runs a script with a top-level await", async () => {
  const outcome = await callControl(AsyncFunctionControl, AWAIT_SCRIPT);
  expect(outcome.error).toBeUndefined();
  expect(outcome.returnedPromise).toBe(true);
  expect(outcome.value).toBe(42);
});

test("AsyncFunctionControl keeps the saved value the script string", () => {
  const comp = new AsyncFunctionControl({ value: AWAIT_SCRIPT });
  const saved = comp.toJsonValue();
  console.log("input:", AWAIT_SCRIPT, "result:", saved);
  expect(saved).toBe(AWAIT_SCRIPT);
});

test("FunctionControl stays synchronous: a top-level await is a SyntaxError", async () => {
  const outcome = await callControl(FunctionControl, AWAIT_SCRIPT);
  expect(outcome.returnedPromise).toBe(false);
  expect(outcome.error?.name).toBe("SyntaxError");
});

test("TransformerCodeControl still gives its value synchronously", () => {
  const script = "return 1 + 1";
  const comp = evalAndReduce(new TransformerCodeControl({ value: script }));
  const value = comp.getView();
  console.log("input:", script, "result:", value);
  expect(value).toBe(2);
});
