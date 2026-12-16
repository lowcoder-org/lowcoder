import "@testing-library/jest-dom";
import { render } from "@testing-library/react";
import { evalAndReduce } from "comps/utils";
// loaded first, as the application does: the comp modules import each other in a cycle
import "./queryComp";
import { LibraryQuery } from "./libraryQuery";

const LOG = "[libraryQuery.residual]";
const INPUT_NAME = "base";
const SAVED = { libraryQueryId: "lib-1", libraryQueryRecordId: "latest", libraryQueryDSL: null };

const jsQuery = (script: string | undefined, inputs: Record<string, unknown>) =>
  evalAndReduce(
    new LibraryQuery({
      dispatch: () => undefined,
      value: { ...SAVED, libraryQueryDSL: { query: { compType: "js", comp: script === undefined ? {} : { script } } }, inputs } as any,
    })
  );
const run = (comp: ReturnType<typeof jsQuery>, call: Record<string, unknown> = { args: {} }) =>
  (comp.getView() as any)(call) as Promise<{ success: boolean; data: unknown; message?: string }>;

describe("the inputs of a library query", () => {
  test("give the comps they hold as their view", () => {
    const comp = new LibraryQuery({ dispatch: () => undefined, value: { ...SAVED, inputs: { [INPUT_NAME]: "1" } } as any });

    expect(comp.children.inputs.getView()).toBe(comp.children.inputs.children);
    expect(Object.keys(comp.children.inputs.getView())).toEqual([INPUT_NAME]);
  });

  test("a change of an input of a query that has no host to tell is accepted without a failure", () => {
    const comp = new LibraryQuery({ value: { ...SAVED, inputs: { [INPUT_NAME]: "1" } } as any });

    expect(() => comp.children.inputs.children[INPUT_NAME].dispatchChangeValueAction("2")).not.toThrow();
  });

  test("draw nothing for a listed input whose comp is missing", () => {
    const comp = new LibraryQuery({ dispatch: () => undefined, value: { ...SAVED, inputs: {} } as any });
    const withInput = comp.children.inputs.setInputs([{ name: INPUT_NAME, description: "d" }]);
    // the list names an input that has no comp (the list and the comps are replaced together, so this guards a half-applied update)
    const listedOnly = Object.assign(Object.create(Object.getPrototypeOf(withInput)), withInput, { children: {} });

    const { container } = render(<>{listedOnly.getPropertyView()}</>);

    console.log(LOG, "drawn for a missing comp:", JSON.stringify(container.innerHTML));
    expect(container).toBeEmptyDOMElement();
  });
});

describe("saving a library query that has no definition yet", () => {
  test("without any saved value, the saved inputs are none", () => {
    const comp = new LibraryQuery({ dispatch: () => undefined } as any);

    expect(comp.toJsonValue().inputs).toBeUndefined();
  });
});

describe("running a library query script", () => {
  test("a definition without a script runs an empty one", async () => {
    const result = await run(jsQuery(undefined, {}));

    expect(result).toMatchObject({ success: true, data: undefined });
  });

  test("a run without arguments keeps the expression of an input that needs them", async () => {
    const result = await run(jsQuery(`return ${INPUT_NAME}`, { [INPUT_NAME]: "{{user.name}}" }), {});

    expect(result.success).toBe(true);
    expect(result.data).not.toBe("Ann");
  });

  test("a number saved into an input reaches the script as the text it is kept as", async () => {
    const result = await run(jsQuery(`return ${INPUT_NAME}`, { [INPUT_NAME]: 5 }));

    expect(result).toMatchObject({ success: true, data: "5" });
  });

  test("a script that throws something without a message fails the query with an empty message", async () => {
    const result = await run(jsQuery("throw {}", {}));

    console.log(LOG, "thrown without a message", result);
    expect(result).toMatchObject({ success: false, data: "", message: "" });
  });
});
