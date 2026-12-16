import { act, screen, waitFor } from "@testing-library/react";
import { customAction } from "lowcoder-core";
import { CascaderWithDefault } from "./cascaderComp";
import { evalAndReduceWithExposing } from "comps/utils";
import { mountComp, renderCompView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { createEventRecorder, primeExposing } from "test/inputComps/selectInput.test.helpers";

const RECORDER = "__cascaderCompTestRecord";
const REGIONS = [
  { value: "eu", label: "Europe", children: [{ value: "cz", label: "Czechia" }, { value: "de", label: "Germany" }] },
  { value: "as", label: "Asia", children: [{ value: "jp", label: "Japan" }] },
];
const OPTIONS_EXPRESSION = `{{${JSON.stringify(REGIONS)}}}`;
const SAMPLE_REGION_LABELS = ["California", "New South Wales"];
const SAMPLE_LEAF_LABEL = "The Golden Gate Bridge";
const SAMPLE_SELECTION = ["California", "San Francisco", "The Golden Gate Bridge"];
const TAB_INDEX = 4;
const execute = (methodName: string, ...params: any[]) => customAction({ type: "execute", methodName, params }, false);
const menuItem = (label: string) =>
  Array.from(document.querySelectorAll(".ant-cascader-menu-item")).find((i) => i.textContent === label) as HTMLElement;
const exposedOf = (rendered: { comp: () => any }) => rendered.comp().exposingValues as any;

describe("CascaderWithDefault model", () => {
  it("a comp created without data starts with the sample data source and the sample selection", () => {
    // `withDefault` fills in the sample options only when the comp is created without any value (a comp dragged onto the canvas)
    const comp: any = evalAndReduceWithExposing(new CascaderWithDefault({ dispatch: () => {} }));
    const options = comp.children.options.getView();
    expect(options.map((option: any) => option.label)).toEqual(SAMPLE_REGION_LABELS);
    expect(options[0].children[0].children[0].label).toBe(SAMPLE_LEAF_LABEL);
    expect(comp.exposingValues.value).toEqual(SAMPLE_SELECTION);
  });

  it("a comp loaded from data that names no options has none", async () => {
    const mounted = await mountComp(CascaderWithDefault, { label: { text: "Where" } });
    primeExposing(mounted);
    expect((mounted.comp() as any).children.options.getView()).toEqual([]);
  });

  it("takes the options and the value from the DSL", async () => {
    const mounted = await mountComp(CascaderWithDefault, { options: OPTIONS_EXPRESSION, value: "{{['eu','cz']}}" });
    primeExposing(mounted);
    expect((mounted.comp() as any).children.options.getView()).toEqual(REGIONS);
    expect((mounted.comp() as any).children.value.getView().value).toEqual(["eu", "cz"]);
  });

  it("setValue and clearValue change the exposed value", async () => {
    const mounted = await mountComp(CascaderWithDefault, { options: OPTIONS_EXPRESSION });
    await act(async () => {
      mounted.dispatch(execute("setValue", ["as", "jp"]) as any);
    });
    expect((mounted.comp() as any).children.value.getView().value).toEqual(["as", "jp"]);
    await act(async () => {
      mounted.dispatch(execute("clearValue") as any);
    });
    expect((mounted.comp() as any).children.value.getView().value).toEqual([]);
  });
});

describe("CascaderWithDefault clear icon", () => {
  let rendered: Awaited<ReturnType<typeof renderCompView<typeof CascaderWithDefault>>>;

  beforeEach(async () => {
    const user = setupUser();
    rendered = await renderCompView(CascaderWithDefault, { options: OPTIONS_EXPRESSION, value: "{{['eu','cz']}}", allowClear: true });
    await user.hover(document.querySelector(".ant-select") as HTMLElement);
    await user.click(document.querySelector(".ant-select-clear") as HTMLElement);
    await rendered.settle();
    await waitFor(() => expect(document.querySelector(".ant-select-selection-item")).toBeNull());
  });

  it("empties the selection shown", () => {
    console.log("[CascaderComp] value after the clear icon", JSON.stringify(exposedOf(rendered).value));
    expect(exposedOf(rendered).value).toBeFalsy();
  });

  // COV-DEF-039: clearing with the clear icon exposes undefined instead of the empty value, here for the cascader (plans/coverage-defects.md)
  it.failing("COV-DEF-039 exposes an empty array after the clear icon, as the clearValue method does", () => {
    expect(exposedOf(rendered).value).toEqual([]);
  });
});

describe("CascaderWithDefault view", () => {
  it("shows the selected path and walks the levels with the user, recording a change", async () => {
    const user = setupUser();
    let rendered: Awaited<ReturnType<typeof renderCompView<typeof CascaderWithDefault>>>;
    const recorder = createEventRecorder<string[]>(RECORDER, () => exposedOf(rendered).value);
    rendered = await renderCompView(CascaderWithDefault, {
      options: OPTIONS_EXPRESSION,
      value: "{{['eu','cz']}}",
      onEvent: recorder.dsl("change"),
    });
    expect(document.querySelector(".ant-cascader")?.textContent).toContain("Europe / Czechia");

    await user.click(document.querySelector(".ant-select-selector") as HTMLElement);
    await user.click(menuItem("Asia"));
    await user.click(menuItem("Japan"));
    await rendered.settle();

    await waitFor(() => expect(recorder.names()).toEqual(["change"]));
    expect(recorder.calls[0][1]).toEqual(["as", "jp"]);
    await waitFor(() => expect(document.querySelector(".ant-select-selection-item")?.textContent).toBe("Asia / Japan"));
  });

  it("filters the paths by the search text when showSearch is on", async () => {
    const user = setupUser();
    await renderCompView(CascaderWithDefault, { options: OPTIONS_EXPRESSION, value: "{{[]}}", showSearch: true });
    await user.click(document.querySelector("input") as HTMLElement);
    await user.keyboard("jap");
    await waitFor(() => expect(document.body.textContent).toContain("Japan"));
    expect(document.body.textContent).not.toContain("Germany");
  });

  it("records focus and blur and sets the tabIndex", async () => {
    const user = setupUser();
    const recorder = createEventRecorder(RECORDER);
    await renderCompView(CascaderWithDefault, { options: OPTIONS_EXPRESSION, tabIndex: TAB_INDEX, onEvent: recorder.dsl("focus", "blur") });
    expect(document.querySelector("input")).toHaveAttribute("tabindex", String(TAB_INDEX));
    await user.click(document.querySelector(".ant-select-selector") as HTMLElement);
    await user.tab();
    await waitFor(() => expect(recorder.names()).toEqual(["focus", "blur"]));
  });

  it("is disabled when the disabled expression is true", async () => {
    await renderCompView(CascaderWithDefault, { options: OPTIONS_EXPRESSION, disabled: "true" });
    expect(document.querySelector(".ant-select")).toHaveClass("ant-select-disabled");
  });

  it("focus and blur methods act on the rendered input", async () => {
    const rendered = await renderCompView(CascaderWithDefault, { options: OPTIONS_EXPRESSION });
    const input = document.querySelector("input") as HTMLInputElement;
    await act(async () => {
      rendered.dispatch(execute("focus") as any);
    });
    expect(document.activeElement).toBe(input);
    await act(async () => {
      rendered.dispatch(execute("blur") as any);
    });
    expect(document.activeElement).not.toBe(input);
  });

  it("renders the placeholder for an empty value", async () => {
    await renderCompView(CascaderWithDefault, { options: OPTIONS_EXPRESSION, value: "{{[]}}", placeholder: "Pick one" });
    expect(screen.getByText("Pick one")).toBeInTheDocument();
  });
});
