// JsonFormsRenderer is the "jsonforms" form type of the JSON Schema Form comp. It is rendered here on its own, with the
// props the comp hands it (schema, data, uiSchema, onChange, onSubmit, validation state), so each field type, each layout
// of the UI schema and each validation path can be fed directly. The container width reaches it through a context that
// the comp's view provides; the width-dependent column spans are tested through the comp (see the last describe).
import "comps";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { trans } from "i18n";
import { stubMatchMedia } from "test/browser.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import ErrorBoundary from "./errorBoundary";
import JsonFormsRenderer from "./JsonFormsRenderer";
import type { JsonFormsRendererProps } from "./types";

/** The renderer's debounce between typing and the `onChange` the app sees. */
const DEBOUNCE_MS = 300;
/** The day the date picker is anchored to; fields of format date may not hold a later day. */
const FIXED_NOW = new Date("2026-06-15T12:00:00");
const PAST_DAY = "2026-06-10";
const FUTURE_DAY = "2026-06-20";

const SUBMIT_LABEL = trans("event.submit");
const STEP_SUBMIT_LABEL = trans("submit");
const NEXT_LABEL = trans("next");
const PREVIOUS_LABEL = trans("previous");
const REQUIRED_MESSAGE = "This field is required";

const FLAT_SCHEMA = {
  type: "object",
  required: ["name"],
  properties: {
    name: { type: "string", title: "Name", description: "Your full name" },
    note: { type: "string", title: "Note", maxLength: 5 },
    born: { type: "string", title: "Born", format: "date" },
    kind: { type: "string", title: "Kind", enum: ["alpha", "beta"] },
    age: { type: "integer", title: "Age", minimum: 1, maximum: 100 },
    score: { type: "number", title: "Score", minimum: 0, maximum: 10 },
    active: { type: "boolean", title: "Active" },
    nothing: { type: "null", title: "Nothing" },
  },
} as any;

type RendererOverrides = Partial<JsonFormsRendererProps>;

function mount(overrides: RendererOverrides = {}) {
  const onChange = jest.fn();
  const onSubmit = jest.fn();
  const onValidationChange = jest.fn();
  const props: JsonFormsRendererProps = {
    schema: FLAT_SCHEMA,
    data: {},
    onChange,
    onSubmit,
    onValidationChange,
    ...overrides,
  };
  // the comp renders the renderer inside this boundary: a render that throws shows its message instead of unmounting the app
  const view = render(
    <ErrorBoundary>
      <JsonFormsRenderer {...props} />
    </ErrorBoundary>
  );
  return {
    ...view,
    onChange,
    onSubmit,
    onValidationChange,
    props,
    update: (next: RendererOverrides) =>
      view.rerender(
        <ErrorBoundary>
          <JsonFormsRenderer {...props} {...next} />
        </ErrorBoundary>
      ),
  };
}

/** The Form.Item of a field, found by its label (the items have no `name`, so the label is not bound to the input). */
const itemOf = (label: string) => screen.getByText(label, { selector: "label" }).closest(".ant-form-item") as HTMLElement;
const inputOf = (label: string) => within(itemOf(label)).getByRole("textbox") as HTMLInputElement;
const flushDebounce = () => act(() => void jest.advanceTimersByTime(DEBOUNCE_MS));
const lastCallOf = (fn: jest.Mock) => fn.mock.calls[fn.mock.calls.length - 1][0];

beforeEach(() => {
  // a render that throws is logged by React before the error boundary catches it
  jest.spyOn(console, "error").mockImplementation(() => {});
  registerRestorer(() => (console.error as jest.Mock).mockRestore());
  jest.useFakeTimers({ now: FIXED_NOW });
  registerRestorer(() => jest.useRealTimers());
  stubMatchMedia(false);
});

describe("JsonFormsRenderer flat form", () => {
  it("renders every field type of the schema with the value of the data", () => {
    const data = { name: "Ada", note: "hi", born: PAST_DAY, kind: "beta", age: 1234, score: 2.5, active: true };
    mount({ data });
    expect(inputOf("Name").value).toBe("Ada");
    expect(within(itemOf("Note")).getByRole("textbox")).toHaveValue("hi");
    expect(within(itemOf("Born")).getByDisplayValue(PAST_DAY)).toBeInTheDocument();
    expect(within(itemOf("Kind")).getByTitle("beta")).toBeInTheDocument();
    // the number input shows thousands separators (its formatter), the data keeps the number
    expect(within(itemOf("Age")).getByRole("spinbutton")).toHaveValue("1,234");
    expect(within(itemOf("Score")).getByRole("spinbutton")).toHaveValue("2.5");
    expect(within(itemOf("Active")).getByRole("switch")).toBeChecked();
    // a type that has no widget falls back to a text input
    expect(within(itemOf("Nothing")).getByRole("textbox")).toHaveValue("");
    expect(screen.getByRole("button", { name: SUBMIT_LABEL })).toBeInTheDocument();
  });

  it("shows an empty form for data without values and an invalid date as no date", () => {
    mount({ data: { born: "not-a-date" } });
    expect(within(itemOf("Born")).getByPlaceholderText("Select date")).toHaveValue("");
    expect(inputOf("Name").value).toBe("");
  });

  it("renders no field for a schema without properties", () => {
    mount({ schema: { type: "object" } as any });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("button", { name: SUBMIT_LABEL })).toBeInTheDocument();
  });

  it("shows typed text at once and reports it to the app once after the debounce", async () => {
    const user = setupUser({ fakeTimers: true });
    const { onChange } = mount({ data: {} });
    await user.type(inputOf("Name"), "Ada");
    expect(inputOf("Name").value).toBe("Ada");
    expect(onChange).not.toHaveBeenCalled();
    flushDebounce();
    console.log("[JsonFormsRenderer] onChange calls after typing:", JSON.stringify(onChange.mock.calls));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(lastCallOf(onChange)).toEqual({ name: "Ada" });
  });

  it("takes data set by the app after the first render", () => {
    const { update } = mount({ data: { name: "first" } });
    update({ data: { name: "second" } });
    expect(inputOf("Name").value).toBe("second");
  });

  it("limits the length of a text only when the UI schema asks for restrict", () => {
    const withRestrict = mount({ uiSchema: { note: { options: { restrict: true } } } as any });
    expect(inputOf("Note")).toHaveAttribute("maxlength", "5");
    withRestrict.unmount();
    mount({ uiSchema: { note: { options: {} } } as any });
    expect(inputOf("Note")).not.toHaveAttribute("maxlength");
  });

  it("renders a multiline text as a textarea, found through the control of a UI schema with elements", async () => {
    const user = setupUser({ fakeTimers: true });
    const uiSchema = { type: "VerticalLayout", elements: [{ type: "Control", scope: "#/properties/note", options: { multi: true, restrict: true } }] };
    const { onChange } = mount({ uiSchema: uiSchema as any });
    const area = within(itemOf("Note")).getByRole("textbox");
    expect(area.tagName).toBe("TEXTAREA");
    expect(area).toHaveAttribute("maxlength", "5");
    await user.type(area, "abc");
    flushDebounce();
    expect(lastCallOf(onChange)).toEqual({ note: "abc" });
    // another field of the same UI schema is a single line input
    expect(inputOf("Name").tagName).toBe("INPUT");
  });

  it("renders a multiline text as a textarea when the UI schema is addressed by field name", () => {
    mount({ uiSchema: { note: { options: { multi: true } } } as any, data: { note: "line" } });
    expect(within(itemOf("Note")).getByRole("textbox").tagName).toBe("TEXTAREA");
  });

  it("reports a typed number as a number", async () => {
    const user = setupUser({ fakeTimers: true });
    const { onChange } = mount({ data: {} });
    const age = within(itemOf("Age")).getByRole("spinbutton");
    await user.type(age, "42");
    flushDebounce();
    expect(lastCallOf(onChange)).toEqual({ age: 42 });
  });

  describe("a number that is emptied", () => {
    let onChange: jest.Mock;
    beforeEach(async () => {
      const user = setupUser({ fakeTimers: true });
      ({ onChange } = mount({ data: { age: 42 } }));
      await user.clear(within(itemOf("Age")).getByRole("spinbutton"));
      flushDebounce();
    });

    it("shows the input empty", () => {
      expect(within(itemOf("Age")).getByRole("spinbutton")).toHaveValue("");
    });

    // COV-DEF-803: emptying a number input reports nothing, the data keeps the old number (plans/coverage-defects.md)
    it.failing("COV-DEF-803 reports null to the app", () => {
      expect(onChange).toHaveBeenLastCalledWith({ age: null });
    });
  });

  it("changes a number with the slider when the UI schema asks for one", async () => {
    const { onChange } = mount({ data: { age: 10 }, uiSchema: { age: { options: { slider: true } } } as any });
    const handle = within(itemOf("Age")).getByRole("slider");
    expect(handle).toHaveAttribute("aria-valuemin", "1");
    expect(handle).toHaveAttribute("aria-valuemax", "100");
    expect(handle).toHaveAttribute("aria-valuenow", "10");
    // user-event's keyboard does not set `which`, which rc-slider reads: the key is sent with fireEvent
    fireEvent.keyDown(handle, { key: "ArrowRight", keyCode: 39, which: 39 });
    flushDebounce();
    expect(lastCallOf(onChange)).toEqual({ age: 11 });
  });

  it("toggles a boolean", async () => {
    const user = setupUser({ fakeTimers: true });
    const { onChange } = mount({ data: { active: false } });
    await user.click(within(itemOf("Active")).getByRole("switch"));
    flushDebounce();
    expect(lastCallOf(onChange)).toEqual({ active: true });
  });

  it("selects one of the enum values", async () => {
    const user = setupUser({ fakeTimers: true });
    const { onChange } = mount({ data: {} });
    await user.click(within(itemOf("Kind")).getByRole("combobox"));
    await user.click(await screen.findByTitle("alpha"));
    flushDebounce();
    expect(lastCallOf(onChange)).toEqual({ kind: "alpha" });
  });
});

describe("JsonFormsRenderer date field", () => {
  const openPicker = async (user: ReturnType<typeof setupUser>) => {
    await user.click(within(itemOf("Born")).getByPlaceholderText("Select date"));
  };
  const cell = (day: string) => document.querySelector(`td[title="${day}"]`) as HTMLElement;

  it("takes a past day as YYYY-MM-DD", async () => {
    const user = setupUser({ fakeTimers: true });
    const { onChange } = mount({ data: { born: "2026-06-01" } });
    await openPicker(user);
    await user.click(cell(PAST_DAY));
    flushDebounce();
    expect(lastCallOf(onChange)).toEqual({ born: PAST_DAY });
  });

  it("does not offer a day after today", async () => {
    const user = setupUser({ fakeTimers: true });
    const { onChange } = mount({ data: { born: "2026-06-01" } });
    await openPicker(user);
    expect(cell(FUTURE_DAY).className).toContain("ant-picker-cell-disabled");
    await user.click(cell(FUTURE_DAY));
    flushDebounce();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("reports null when the date is cleared", async () => {
    const user = setupUser({ fakeTimers: true });
    const { onChange } = mount({ data: { born: PAST_DAY } });
    const picker = within(itemOf("Born")).getByDisplayValue(PAST_DAY).closest(".ant-picker") as HTMLElement;
    await user.hover(picker);
    await user.click(picker.querySelector(".ant-picker-clear") as HTMLElement);
    flushDebounce();
    expect(lastCallOf(onChange)).toEqual({ born: null });
  });
});

describe("JsonFormsRenderer focus and validation of a field", () => {
  it("shows the description of a field while it has the focus", async () => {
    const user = setupUser({ fakeTimers: true });
    mount();
    expect(screen.queryByText("Your full name")).toBeNull();
    await user.click(inputOf("Name"));
    expect(screen.getByText("Your full name")).toBeInTheDocument();
    await user.tab();
    expect(screen.queryByText("Your full name")).toBeNull();
  });

  it("validates a required field when it loses the focus and tells the app", async () => {
    const user = setupUser({ fakeTimers: true });
    const { onValidationChange } = mount({ data: { name: "" } });
    await user.click(inputOf("Name"));
    await user.tab();
    expect(within(itemOf("Name")).getByText(REQUIRED_MESSAGE)).toBeInTheDocument();
    expect(itemOf("Name").className).toContain("ant-form-item-has-error");
    expect(lastCallOf(onValidationChange)).toEqual({ name: { errors: [REQUIRED_MESSAGE], touched: true } });
  });

  it.each([
    { label: "too short", value: "ab", message: "Minimum length is 3" },
    { label: "too long", value: "abcdefg", message: "Maximum length is 5" },
    { label: "not matching the pattern", value: "abcd", message: "Invalid format" },
  ])("a text that is $label gets '$message' on blur", async ({ value, message }) => {
    const user = setupUser({ fakeTimers: true });
    const schema = { type: "object", properties: { code: { type: "string", title: "Code", minLength: 3, maxLength: 5, pattern: "^[a-c]+$" } } };
    mount({ schema: schema as any, data: { code: value } });
    await user.click(inputOf("Code"));
    await user.tab();
    expect(within(itemOf("Code")).getByText(new RegExp(message))).toBeInTheDocument();
  });

  it("accepts a text that meets every constraint", async () => {
    const user = setupUser({ fakeTimers: true });
    const schema = { type: "object", properties: { code: { type: "string", title: "Code", minLength: 3, maxLength: 5, pattern: "^[a-c]+$" } } };
    const { onValidationChange } = mount({ schema: schema as any, data: { code: "abc" } });
    await user.click(inputOf("Code"));
    await user.tab();
    expect(lastCallOf(onValidationChange)).toEqual({ code: { errors: [], touched: true } });
    expect(itemOf("Code").className).not.toContain("ant-form-item-has-error");
  });

  it.each([
    { label: "below the minimum", value: 0, message: "Minimum value is 1" },
    { label: "above the maximum", value: 11, message: "Maximum value is 10" },
  ])("a number $label gets '$message' on blur", async ({ value, message }) => {
    const user = setupUser({ fakeTimers: true });
    const schema = { type: "object", properties: { level: { type: "number", title: "Level", minimum: 1, maximum: 10 } } };
    mount({ schema: schema as any, data: { level: value } });
    await user.click(within(itemOf("Level")).getByRole("spinbutton"));
    await user.tab();
    expect(within(itemOf("Level")).getByText(message)).toBeInTheDocument();
  });

  it("shows the validation state the app provides instead of its own", () => {
    const external = { name: { errors: ["Custom boom"], touched: true } };
    mount({ validationState: external });
    expect(within(itemOf("Name")).getByText("Custom boom")).toBeInTheDocument();
    expect(itemOf("Name").className).toContain("ant-form-item-has-error");
  });

  it("blur adds the field to the provided validation state without losing the other fields", async () => {
    const user = setupUser({ fakeTimers: true });
    const external = { age: { errors: [], touched: true } };
    const { onValidationChange } = mount({ data: { name: "" }, validationState: external });
    await user.click(inputOf("Name"));
    await user.tab();
    expect(lastCallOf(onValidationChange)).toEqual({
      age: { errors: [], touched: true },
      name: { errors: [REQUIRED_MESSAGE], touched: true },
    });
  });
});

describe("JsonFormsRenderer submit", () => {
  const requiredName = { type: "object", required: ["name"], properties: { name: { type: "string", title: "Name" } } } as any;

  it("calls onSubmit for valid data", async () => {
    const user = setupUser({ fakeTimers: true });
    const { onSubmit } = mount({ schema: requiredName, data: { name: "Ada" } });
    await user.click(screen.getByRole("button", { name: SUBMIT_LABEL }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("shows the errors of every field after a submit and a second click does not submit again", async () => {
    const user = setupUser({ fakeTimers: true });
    const { onSubmit, onValidationChange } = mount({ schema: requiredName, data: { name: "" } });
    await user.click(screen.getByRole("button", { name: SUBMIT_LABEL }));
    expect(within(itemOf("Name")).getByText(REQUIRED_MESSAGE)).toBeInTheDocument();
    const submitsAfterFirstClick = onSubmit.mock.calls.length;
    await user.click(screen.getByRole("button", { name: SUBMIT_LABEL }));
    console.log("[JsonFormsRenderer] onSubmit calls after the first and the second click:", submitsAfterFirstClick, onSubmit.mock.calls.length);
    expect(lastCallOf(onValidationChange)).toEqual({ name: { errors: [REQUIRED_MESSAGE], touched: true } });
    // whether the first click submits is COV-DEF-045; the second, made with the errors visible, must add no submit
    expect(onSubmit.mock.calls.length).toBe(submitsAfterFirstClick);
  });

  describe("an empty required field, after the first click on submit", () => {
    let onSubmit: jest.Mock;
    beforeEach(async () => {
      const user = setupUser({ fakeTimers: true });
      ({ onSubmit } = mount({ schema: requiredName, data: { name: "" } }));
      await user.click(screen.getByRole("button", { name: SUBMIT_LABEL }));
    });

    it("shows the error of the field", () => {
      expect(within(itemOf("Name")).getByText(REQUIRED_MESSAGE)).toBeInTheDocument();
    });

    // COV-DEF-045: the first submit click is not blocked by a required field that is empty (plans/coverage-defects.md)
    it.failing("COV-DEF-045 the first click on submit does not submit", () => {
      expect(onSubmit).not.toHaveBeenCalled();
    });
  });

  it("validates nested objects after a submit and reports each path", async () => {
    const user = setupUser({ fakeTimers: true });
    const schema = {
      type: "object",
      properties: {
        address: { type: "object", title: "Address", properties: { street: { type: "string", title: "Street", minLength: 3 } } },
      },
    } as any;
    const { onValidationChange } = mount({ schema, data: { address: { street: "ab" } } });
    await user.click(screen.getByRole("button", { name: SUBMIT_LABEL }));
    const state = lastCallOf(onValidationChange);
    console.log("[JsonFormsRenderer] validation state after submit:", JSON.stringify(state));
    expect(state["address"]).toEqual({ errors: [], touched: true });
    expect(state["address.street"]).toEqual({ errors: ["Minimum length is 3"], touched: true });
  });

  it("clears the validation state after a submit when the form is reset afterwards", async () => {
    const user = setupUser({ fakeTimers: true });
    const { onSubmit, onValidationChange } = mount({ schema: requiredName, data: { name: "Ada" }, resetAfterSubmit: true });
    await user.click(screen.getByRole("button", { name: SUBMIT_LABEL }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(lastCallOf(onValidationChange)).toEqual({});
  });

  it("keeps the validation state after a submit that is not reset", async () => {
    const user = setupUser({ fakeTimers: true });
    const { onValidationChange } = mount({ schema: requiredName, data: { name: "Ada" } });
    await user.click(screen.getByRole("button", { name: SUBMIT_LABEL }));
    expect(lastCallOf(onValidationChange)).toEqual({ name: { errors: [], touched: true } });
  });

  it("validates again when the data changes after a submit", async () => {
    const user = setupUser({ fakeTimers: true });
    const { update, onValidationChange } = mount({ schema: requiredName, data: { name: "" } });
    await user.click(screen.getByRole("button", { name: SUBMIT_LABEL }));
    update({ data: { name: "Ada" } });
    expect(lastCallOf(onValidationChange)).toEqual({ name: { errors: [], touched: true } });
  });
});

describe("JsonFormsRenderer nested objects and arrays", () => {
  const nested = {
    type: "object",
    properties: {
      address: { type: "object", title: "Address", properties: { street: { type: "string", title: "Street" } } },
      tags: { type: "array", title: "Tags", items: { type: "string", title: "Tag" } },
    },
  } as any;

  it("renders the fields of a nested object and reports an edit inside the object", async () => {
    const user = setupUser({ fakeTimers: true });
    const { onChange } = mount({ schema: nested, data: { address: { street: "Main", zip: "1" } } });
    expect(inputOf("Street").value).toBe("Main");
    await user.type(inputOf("Street"), "!");
    flushDebounce();
    // the sibling the schema does not know stays in the object
    expect(lastCallOf(onChange)).toEqual({ address: { street: "Main!", zip: "1" } });
  });

  it("renders the items of an array with a remove button each and an add button", () => {
    mount({ schema: nested, data: { tags: ["a", "b"] } });
    const tags = itemOf("Tags");
    expect(within(tags).getAllByRole("textbox").map((input) => (input as HTMLInputElement).value)).toEqual(["a", "b"]);
    expect(within(tags).getAllByRole("button", { name: "Remove" })).toHaveLength(2);
    expect(within(tags).getByRole("button", { name: "Add Item" })).toBeInTheDocument();
  });

  it("renders an array without data as an empty list", () => {
    mount({ schema: nested, data: {} });
    const tags = itemOf("Tags");
    expect(within(tags).queryAllByRole("textbox")).toHaveLength(0);
    expect(within(tags).getByRole("button", { name: "Add Item" })).toBeInTheDocument();
  });

  it("answers the add button with a change of the data", async () => {
    const user = setupUser({ fakeTimers: true });
    const { onChange } = mount({ schema: nested, data: { tags: ["a"] } });
    await user.click(within(itemOf("Tags")).getByRole("button", { name: "Add Item" }));
    flushDebounce();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  describe.each([
    { action: "adding an item", expected: ["a", ""], act: (user: ReturnType<typeof setupUser>) => user.click(within(itemOf("Tags")).getByRole("button", { name: "Add Item" })) },
    { action: "removing the only item", expected: [], act: (user: ReturnType<typeof setupUser>) => user.click(within(itemOf("Tags")).getByRole("button", { name: "Remove" })) },
    { action: "editing the item", expected: ["ab"], act: (user: ReturnType<typeof setupUser>) => user.type(within(itemOf("Tags")).getByRole("textbox"), "b") },
  ])("an array with one item, after $action", ({ expected, act }) => {
    let onChange: jest.Mock;
    let reported: { tags: unknown };
    beforeEach(async () => {
      const user = setupUser({ fakeTimers: true });
      ({ onChange } = mount({ schema: nested, data: { tags: ["a"] } }));
      await act(user);
      flushDebounce();
      // the payload is captured here: a run that delivered nothing is a setup error, not the defect
      if (onChange.mock.calls.length === 0) {
        throw new Error("setup: the renderer delivered no change to the app");
      }
      reported = lastCallOf(onChange);
    });

    it("tells the app about the change", () => {
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    // COV-DEF-049: add, remove and edit of an array item store the array as an object (plans/coverage-defects.md)
    it.failing("COV-DEF-049 reports the array", () => {
      expect(reported.tags).toEqual(expected);
    });
  });
});
