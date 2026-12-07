import { evalAndReduce } from "comps/utils";
import { fromValue } from "lowcoder-core";
import { RunScriptAction } from "./runScript";

/** The action of a script that sees `gate.wait()` the way an app script sees `query1.run()`. */
function actionOf(script: string, wait: () => Promise<unknown>) {
  const comp = evalAndReduce(
    new RunScriptAction({ value: { script } }),
    { gate: fromValue({}) },
    { gate: { wait } }
  );
  return comp.getView();
}

/** Lets every already-resolved promise run its callbacks. */
const flushPromises = () => new Promise((resolve) => setTimeout(resolve));

test("the action stays pending until the script's awaited promise settles", async () => {
  const script = "const v = await gate.wait(); return v * 2";
  let open: (value: number) => void = () => {};
  const gate = new Promise<number>((resolve) => (open = resolve));
  const states: string[] = [];

  const run = actionOf(script, () => gate)().then((value) => {
    states.push("settled");
    return value;
  });
  await flushPromises();
  const beforeOpen = [...states];
  open(21);
  const value = await run;
  console.log("input:", script, "result:", { beforeOpen, afterOpen: states, value });

  expect(beforeOpen).toEqual([]);
  expect(states).toEqual(["settled"]);
  expect(value).toBe(42);
});

test("a throw after await rejects the action's promise", async () => {
  const script = 'await gate.wait(); throw new TypeError("boom")';
  const error = await actionOf(script, () => Promise.resolve())().then(
    () => undefined,
    (e: Error) => e
  );
  console.log("input:", script, "result:", String(error));
  expect(error?.name).toBe("TypeError");
  expect(error?.message).toBe("boom");
});
