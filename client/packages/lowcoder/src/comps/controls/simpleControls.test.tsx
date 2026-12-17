import { screen, waitFor, within, fireEvent } from "@testing-library/react";
import { buildComp } from "test/compHarness.test.helpers";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { createTestStore } from "test/pageHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { findCodeEditors, renderControl } from "test/controls/controls.test.helpers";
import { trans } from "i18n";
import { AppTypeEnum } from "constants/applicationConstants";
import { evalAndReduce } from "comps/utils";
import AppSelectControl from "./appSelectControl";
import CompNameControl from "./compNameControl";
import { ContextJsonControl } from "./contextCodeControl";
import { AssetType, IconscoutControl } from "./iconscoutControl";
import { MarginControl } from "./marginControl";
import { numberSimpleControl } from "./numberSimpleControl";
import { PaddingControl } from "./paddingControl";
import QuerySelectControl from "./querySelectControl";
import { RefControl } from "./refControl";
import SimpleStringControl from "./simpleStringControl";
import { SliderControl } from "./sliderControl";
import { stringSimpleControl } from "./stringSimpleControl";

// the first code editor of a worker loads lazily; under a coverage run with every suite in parallel such a test needs more than the default 5 s
const COLD_EDITOR_TEST_TIMEOUT_MS = 20000;
/** The longest a `waitFor` waits in the tests that fail on a CPU-starved CI runner (the default is 1 s). */
const SLOW_WAIT_MS = 15000;
const LABEL = "Value";
const optionTexts = () => Array.from(document.querySelectorAll(".ant-select-item-option")).map((o) => o.textContent);

describe("numberSimpleControl", () => {
  const Control = numberSimpleControl(5);

  it("starts at its default value, zero without one", () => {
    expect(buildComp(Control, null as any).value).toBe(5);
    expect(buildComp(numberSimpleControl(), null as any).value).toBe(0);
    expect(buildComp(Control, 12 as any).value).toBe(12);
  });

  it("dispatches a typed number that reaches the minimum", async () => {
    const user = setupUser();
    const host = renderControl(Control, 5, (comp) => comp.propertyView({ label: LABEL, min: 1 }));

    const input = screen.getByRole("spinbutton");
    await user.clear(input);
    await user.type(input, "7");

    expect(host.comp().value).toBe(7);
    expect(input.closest("div[class]")?.parentElement?.classList.contains("error")).toBe(false);
  });

  it("marks a number below the minimum as an error and keeps the stored value", async () => {
    const user = setupUser();
    const host = renderControl(Control, 5, (comp) => comp.propertyView({ label: LABEL, min: 3 }));

    const input = screen.getByRole("spinbutton");
    await user.clear(input);
    await user.type(input, "2");

    expect(host.comp().value).toBe(5);
    expect(host.actions()).toEqual([]);
    expect(document.querySelector(".error")).not.toBeNull();
  });

  it("shows its label, the placeholder and an extra node after the input", () => {
    renderControl(Control, 5, (comp) =>
      comp.propertyView({ label: LABEL, min: 1, placeholder: "units", lastNode: <i>unit-label</i> })
    );
    expect(screen.getByText(LABEL)).toBeInTheDocument();
    expect(screen.getByPlaceholderText("units")).toBeInTheDocument();
    expect(screen.getByText("unit-label")).toBeInTheDocument();
  });

  it("refuses the generic property view", () => {
    expect(() => buildComp(Control, null as any).getPropertyView()).toThrow("Method not implemented.");
  });

  // COV-DEF-255: a number box without a minimum accepts nothing (plans/coverage-defects.md)
  it("accepts a number that is not below the minimum when the minimum is a positive number (fix-agnostic precondition)", async () => {
    const user = setupUser();
    const host = renderControl(Control, 5, (comp) => comp.propertyView({ label: LABEL, min: 5 }));
    const input = screen.getByRole("spinbutton");
    await user.clear(input);
    await user.type(input, "6");
    expect(host.comp().value).toBe(6);
  });

  describe("COV-DEF-255 typing into a number box", () => {
    // the typing happens in beforeEach, outside the inverted tests: only the stored value is compared there
    async function typeNumber(props: Record<string, unknown>, text: string) {
      const user = setupUser();
      const host = renderControl(Control, 5, (comp) => comp.propertyView({ label: LABEL, ...props }));
      const input = screen.getByRole("spinbutton");
      await user.clear(input);
      await user.type(input, text);
      return { host, input };
    }

    describe("no minimum", () => {
      let typed: Awaited<ReturnType<typeof typeNumber>>;
      beforeEach(async () => {
        typed = await typeNumber({}, "9");
      });

      it("precondition: the box shows what was typed", () => {
        expect(screen.getByRole("spinbutton")).toHaveValue("9");
      });

      it.failing("COV-DEF-255 dispatches a typed number when no minimum is given", () => {
        expect(typed.host.comp().value).toBe(9);
      });
    });

    describe("minimum zero", () => {
      let typed: Awaited<ReturnType<typeof typeNumber>>;
      beforeEach(async () => {
        typed = await typeNumber({ min: 0 }, "0");
      });

      it("precondition: the box shows what was typed", () => {
        expect(screen.getByRole("spinbutton")).toHaveValue("0");
      });

      it.failing("COV-DEF-255 dispatches zero when the minimum is zero", () => {
        expect(typed.host.comp().value).toBe(0);
      });
    });
  });
});

describe("stringSimpleControl", () => {
  it("starts empty, or at the given default, and ignores the empty default when saving", () => {
    expect(buildComp(stringSimpleControl(), null as any).value).toBe("");
    expect(buildComp(stringSimpleControl("hello"), null as any).value).toBe("hello");
    expect(new (stringSimpleControl())({}).IGNORABLE_DEFAULT_VALUE).toBe("");
    expect(new (stringSimpleControl("hello"))({}).IGNORABLE_DEFAULT_VALUE).toBeUndefined();
  });

  it("dispatches what is typed and draws the label and placeholder", async () => {
    const user = setupUser();
    const Control = stringSimpleControl();
    const host = renderControl(Control, "", (comp) => comp.propertyView({ label: LABEL, placeholder: "type here" }));

    await user.type(screen.getByPlaceholderText("type here"), "abc");

    // the design input reports a change after its typing debounce
    await waitFor(() => expect(host.comp().value).toBe("abc"));
    expect(screen.getByText(LABEL)).toBeInTheDocument();
  });

  it("refuses the generic property view", () => {
    expect(() => buildComp(stringSimpleControl(), null as any).getPropertyView()).toThrow("Method not implemented.");
  });
});

describe("SimpleStringControl", () => {
  it("dispatches what is typed, in its generic property view as well", async () => {
    const user = setupUser();
    const host = renderControl(SimpleStringControl, "x", (comp) => comp.getPropertyView());

    const input = screen.getByDisplayValue("x");
    await user.type(input, "yz");

    await waitFor(() => expect(host.comp().value).toBe("xyz"));
  });

  it("shows the placeholder given to propertyView", () => {
    renderControl(SimpleStringControl, "", (comp) => comp.propertyView({ placeholder: "name", label: LABEL }));
    expect(screen.getByPlaceholderText("name")).toBeInTheDocument();
  });
});

describe("SliderControl", () => {
  it("starts at 24 and changes with the keyboard within 1 to 48", () => {
    const host = renderControl(SliderControl, 24, (comp) => comp.getPropertyView());

    const handle = screen.getByRole("slider");
    expect(handle).toHaveAttribute("aria-valuemin", "1");
    expect(handle).toHaveAttribute("aria-valuemax", "48");
    expect(handle).toHaveAttribute("aria-valuenow", "24");
    fireEvent.keyDown(handle, { key: "ArrowRight", keyCode: 39, which: 39 });
    fireEvent.keyDown(handle, { key: "ArrowRight", keyCode: 39, which: 39 });

    expect(host.comp().value).toBe(26);
    expect(handle).toHaveAttribute("aria-valuenow", "26");
  });

  it("draws 24 for a stored zero, as the box has no zero position", () => {
    renderControl(SliderControl, 0, (comp) => comp.propertyView({ label: "Size" }));
    expect(screen.getByRole("slider")).toHaveAttribute("aria-valuenow", "24");
    expect(screen.getByText("Size")).toBeInTheDocument();
  });

  it("stores 24 for a new control", () => {
    expect(buildComp(SliderControl, null as any).value).toBe(24);
  });
});

describe.each([
  ["PaddingControl", PaddingControl],
  ["MarginControl", MarginControl],
])("%s", (_name, Control) => {
  const SIDES = ["left", "right", "top", "bottom"] as const;

  it("views the four sides as strings, empty by default", () => {
    expect(buildComp(Control, null as any).getView()).toEqual({ left: "", right: "", top: "", bottom: "" });
  });

  it("views what was stored for each side", () => {
    const value = { left: "1px", right: "2px", top: "3px", bottom: "4px" };
    expect(buildComp(Control, value as any).getView()).toEqual(value);
  });

  it("draws one editor per side in the order top, right, bottom, left", async () => {
    renderControl(Control, { top: "9px" }, (comp) => comp.getPropertyView());
    const editors = await findCodeEditors(4);
    expect(editors).toHaveLength(4);
    const labels = SIDES.map((side) => trans(`componentDoc.${side}`));
    const order = Array.from(document.body.querySelectorAll("span"))
      .map((span) => span.textContent)
      .filter((text) => labels.includes(text ?? ""));
    expect(order).toEqual([trans("componentDoc.top"), trans("componentDoc.right"), trans("componentDoc.bottom"), trans("componentDoc.left")]);
  });
});

describe("RefControl", () => {
  it("holds the last element it was given, and forgets it for null", () => {
    const ref = new RefControl<HTMLDivElement>({});
    const element = document.createElement("div");
    const setRef = ref.getView();

    setRef(element);
    expect(ref.viewRef).toBe(element);
    setRef(null);
    expect(ref.viewRef).toBeNull();
  });

  it("hands out one stable setter, so that a React ref prop does not see a new function on every render", () => {
    const ref = new RefControl<HTMLDivElement>({});
    expect(ref.getView()).toBe(ref.getView());
    // the setter is bound: React calls a ref callback without the control as `this`
    const setRef = ref.getView();
    const element = document.createElement("div");
    setRef.call(undefined, element);
    expect(ref.viewRef).toBe(element);
  });

  it("persists nothing, ignores every action, has no node and no property view", () => {
    const ref = new RefControl<HTMLDivElement>({});
    expect(ref.toJsonValue()).toEqual({});
    expect(ref.NO_PERSISTENCE).toBe(true);
    expect(ref.reduce({ type: "any" } as any)).toBe(ref);
    expect(ref.nodeWithoutCache()).toBeUndefined();
    expect(() => ref.getPropertyView()).toThrow("Method not implemented.");
  });
});

describe("IconscoutControl", () => {
  it("keeps the serialized asset types of the retired catalogue", () => {
    expect(AssetType).toEqual({ ICON: "icon", ILLUSTRATION: "illustration", LOTTIE: "lottie" });
  });

  it("starts with an empty asset and keeps a stored one", () => {
    const Control = IconscoutControl();
    const asset = { uuid: "u1", value: "v1", preview: "p1" };
    expect(buildComp(Control, null as any).value).toEqual({ uuid: "", value: "", preview: "" });
    expect(buildComp(Control, asset as any).value).toEqual(asset);
    expect(new Control({}).IGNORABLE_DEFAULT_VALUE).toBe(false);
  });

  it("explains that the catalogue is retired instead of offering a picker", () => {
    renderControl(IconscoutControl(AssetType.LOTTIE), null, (comp) => comp.propertyView({ label: "Animation" }));
    expect(screen.getByText("Animation")).toBeInTheDocument();
    expect(screen.getByText(/Premium Media Pack has been retired/)).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("refuses the generic property view", () => {
    expect(() => buildComp(IconscoutControl(), null as any).getPropertyView()).toThrow("Method not implemented.");
  });
});

describe("CompNameControl", () => {
  const COMP_NAME = "button1";

  function fakeEditorState(overrides: Partial<{ rename: jest.Mock; checkRename: jest.Mock }> = {}) {
    return {
      rename: overrides.rename ?? jest.fn(() => true),
      checkRename: overrides.checkRename ?? jest.fn(() => ""),
    };
  }

  const nameInput = () => screen.getByDisplayValue(/.*/) as HTMLInputElement;

  it("renames the comp in the editor and stores the new name when the input loses focus", async () => {
    const user = setupUser();
    const editorState = fakeEditorState();
    const host = renderControl(CompNameControl, COMP_NAME, (comp) => comp.getPropertyView(), { editorState });

    const input = nameInput();
    await user.clear(input);
    await user.type(input, "submit");
    await waitFor(() => expect(editorState.checkRename).toHaveBeenLastCalledWith(COMP_NAME, "submit"));
    await user.tab();

    expect(editorState.rename).toHaveBeenCalledWith(COMP_NAME, "submit");
    expect(host.comp().getView()).toBe("submit");
  });

  it("renames on Enter as well", async () => {
    const user = setupUser();
    const editorState = fakeEditorState();
    const host = renderControl(CompNameControl, COMP_NAME, (comp) => comp.getPropertyView(), { editorState });

    const input = nameInput();
    await user.clear(input);
    await user.type(input, "go{Enter}");

    expect(editorState.rename).toHaveBeenCalledWith(COMP_NAME, "go");
    expect(host.comp().getView()).toBe("go");
  });

  it("keeps the old name when the editor refuses the rename", async () => {
    const user = setupUser();
    const editorState = fakeEditorState({ rename: jest.fn(() => false) });
    const host = renderControl(CompNameControl, COMP_NAME, (comp) => comp.getPropertyView(), { editorState });

    await user.clear(nameInput());
    await user.type(nameInput(), "taken");
    await user.tab();

    expect(editorState.rename).toHaveBeenCalledWith(COMP_NAME, "taken");
    expect(host.actions()).toEqual([]);
    expect(host.comp().getView()).toBe(COMP_NAME);
  });

  it("shows the editor's complaint while typing and puts the old name back when the input loses focus", async () => {
    const user = setupUser();
    const editorState = fakeEditorState({ checkRename: jest.fn(() => "name already exists") });
    const host = renderControl(CompNameControl, COMP_NAME, (comp) => comp.getPropertyView(), { editorState });

    await user.clear(nameInput());
    await user.type(nameInput(), "dup");
    expect(await screen.findByText("name already exists")).toBeInTheDocument();
    await user.tab();

    expect(editorState.rename).not.toHaveBeenCalled();
    expect(host.comp().getView()).toBe(COMP_NAME);
  });

  it("validates with the caller's rule instead of the editor's when one is given, and reports the finished name", async () => {
    const user = setupUser();
    const onValidate = jest.fn((_previous: string, next: string) => (next.includes(" ") ? "no spaces" : ""));
    const onFinish = jest.fn();
    const editorState = fakeEditorState();
    const host = renderControl(
      CompNameControl,
      COMP_NAME,
      (comp) => comp.propertyView({ label: "Name", onValidate, onFinish }),
      { editorState }
    );

    expect(screen.getByText("Name")).toBeInTheDocument();
    // Each value is pasted as one event, not typed key by key: a starved CI core drops or reorders the
    // keystrokes of a controlled input, and the waits are as long as the cold-editor test timeout.
    await user.clear(nameInput());
    await user.click(nameInput());
    await user.paste("a b");
    expect(await screen.findByText("no spaces", {}, { timeout: SLOW_WAIT_MS })).toBeInTheDocument();
    await user.clear(nameInput());
    await user.click(nameInput());
    await user.paste("ab");
    await waitFor(() => expect(screen.queryByText("no spaces")).toBeNull(), { timeout: SLOW_WAIT_MS });
    await waitFor(() => expect(nameInput().value).toBe("ab"), { timeout: SLOW_WAIT_MS });
    // The caller's rule runs after a debounce: leaving the field first would validate against the name
    // the blur has already stored ("ab" -> "ab"), so wait for the validation of the typed value.
    await waitFor(() => expect(onValidate).toHaveBeenCalledWith(COMP_NAME, "ab"), { timeout: SLOW_WAIT_MS });
    await user.tab();

    expect(onValidate).toHaveBeenCalledWith(COMP_NAME, "ab");
    expect(editorState.rename).not.toHaveBeenCalled();
    expect(editorState.checkRename).not.toHaveBeenCalled();
    expect(host.comp().getView()).toBe("ab");
    expect(onFinish).toHaveBeenCalledWith(COMP_NAME, "ab");
}, COLD_EDITOR_TEST_TIMEOUT_MS);

  it("remembers the name it had when the input got focus, as the base of the next rename", async () => {
    const user = setupUser();
    const editorState = fakeEditorState();
    renderControl(CompNameControl, COMP_NAME, (comp) => comp.getPropertyView(), { editorState });

    await user.clear(nameInput());
    await user.type(nameInput(), "one");
    await user.tab();
    await user.click(nameInput());
    await user.clear(nameInput());
    await user.type(nameInput(), "two");
    await user.tab();

    expect(editorState.rename).toHaveBeenNthCalledWith(1, COMP_NAME, "one");
    expect(editorState.rename).toHaveBeenNthCalledWith(2, "one", "two");
  });
});

describe("QuerySelectControl", () => {
  const editorState = { queryCompInfoList: () => [{ name: "query1" }, { name: "query2" }] };

  it("starts without a selected query", () => {
    expect(buildComp(QuerySelectControl, null as any).getView()).toEqual({ value: "" });
  });

  it("lists the queries of the app and stores the one that is picked", async () => {
    const user = setupUser();
    const host = renderControl(QuerySelectControl, { value: "" }, (comp) => comp.propertyView({ label: "Query" }), { editorState });

    expect(screen.getByText("Query")).toBeInTheDocument();
    await user.click(screen.getByRole("combobox"));
    expect(optionTexts()).toEqual(["query1", "query2"]);
    await user.click(within(document.querySelector(".ant-select-dropdown") as HTMLElement).getByText("query2"));

    expect(host.comp().getView()).toEqual({ value: "query2" });
  });

  it("shows the stored query as selected", () => {
    renderControl(QuerySelectControl, { value: "query1" }, (comp) => comp.propertyView({ label: "Query" }), { editorState });
    expect(document.querySelector(".ant-select-selection-item")?.textContent).toBe("query1");
  });
});

describe("AppSelectControl (application select)", () => {
  const APPS = [
    { applicationId: "app-1", name: "Alpha", applicationType: AppTypeEnum.Application, applicationStatus: "NORMAL" },
    { applicationId: "app-2", name: "Beta", applicationType: AppTypeEnum.Application, applicationStatus: "NORMAL" },
  ];

  it("views the stored application id", () => {
    expect(buildComp(AppSelectControl, { applicationId: "app-2" } as any).getView()).toBe("app-2");
  });

  it("offers the applications and stores the one that is picked", async () => {
    const user = setupUser();
    const { store } = createTestStore({ preloadedState: { ui: { application: { applicationList: APPS } } } as any });
    const host = renderControl(AppSelectControl, { applicationId: "app-1" }, (comp) => comp.getPropertyView(), {
      wrap: (tree) => (
        <Provider store={store}>
          <MemoryRouter>{tree}</MemoryRouter>
        </Provider>
      ),
    });

    expect(screen.getByText(trans("prop.selectApp"))).toBeInTheDocument();
    await user.click(screen.getByRole("combobox"));
    expect(optionTexts()).toEqual(["Alpha", "Beta"]);
    await user.click(within(document.querySelector(".ant-select-dropdown") as HTMLElement).getByText("Beta"));

    expect(host.comp().getView()).toBe("app-2");
  });
});

describe("ContextJsonControl", () => {
  it("evaluates its code against the context given when the view is called", () => {
    const comp = evalAndReduce(new ContextJsonControl({ value: "{{item.n * 2}}" } as any));

    const view = comp.getView();
    expect(view({ item: { n: 4 } })).toBe(8);
    expect(view({ item: { n: 10 } })).toBe(20);
  });

  it("saves the code text as written", () => {
    const comp = new ContextJsonControl({ value: "{{item}}" } as any);
    expect(comp.toJsonValue()).toBe("{{item}}");
  });

  it("keeps the evaluated code node while its text does not change", () => {
    const comp = evalAndReduce(new ContextJsonControl({ value: "{{item}}" } as any));
    const again = evalAndReduce(comp);
    const nodeOf = (c: typeof comp) => Object.values(c.extraNode().node)[0];
    expect(nodeOf(again)).toBe(nodeOf(comp));
    const changed = evalAndReduce(comp.reduce(comp.changeChildAction("text", "{{item.x}}") as any));
    expect(nodeOf(changed)).not.toBe(nodeOf(comp));
  });

  it("draws the editor of its code, with the label it is given", async () => {
    renderControl(ContextJsonControl, "{{item}}", (comp) => comp.propertyView({ label: "Map data" }));
    expect(screen.getByText("Map data")).toBeInTheDocument();
    await findCodeEditors(1);
  });

  it("has no generic property view, as its code control has none", () => {
    expect(() => buildComp(ContextJsonControl, "{{item}}" as any).getPropertyView()).toThrow("Method not implemented.");
  });
});
