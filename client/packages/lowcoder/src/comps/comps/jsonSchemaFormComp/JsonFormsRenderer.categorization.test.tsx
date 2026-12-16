// The UI schema of type "Categorization" turns JsonFormsRenderer into tabs or a stepper: categories (shown or hidden by a
// rule), controls (one field each, by scope) and horizontal layouts. Rendered on its own with the props the comp hands it.
import "comps";
import { act, render, screen, within } from "@testing-library/react";
import { trans } from "i18n";
import { stubMatchMedia } from "test/browser.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import ErrorBoundary from "./errorBoundary";
import JsonFormsRenderer from "./JsonFormsRenderer";
import type { JsonFormsRendererProps } from "./types";

const DEBOUNCE_MS = 300;
const NEXT_LABEL = trans("next");
const PREVIOUS_LABEL = trans("previous");
const STEP_SUBMIT_LABEL = trans("submit");
const RETRY_LABEL = trans("jsonSchemaForm.retry");
/** An i18n key of the app: a category that names one shows its translation instead of its own label. */
const I18N_KEY = "event.submit";

const SCHEMA = {
  type: "object",
  required: ["name"],
  properties: {
    kind: { type: "string", title: "Kind" },
    name: { type: "string", title: "Name" },
    nickname: { type: "string", title: "Nickname" },
    note: { type: "string", title: "Note" },
    address: {
      type: "object",
      title: "Address",
      properties: { street: { type: "string", title: "Street" } },
    },
    profile: {
      type: "object",
      title: "Profile",
      properties: { role: { type: "string", title: "Role" } },
    },
    secret: { type: "string", title: "Secret" },
  },
} as any;

const control = (scope: string, extra: Record<string, unknown> = {}) => ({ type: "Control", scope: `#/properties/${scope}`, ...extra });
const showWhen = (field: string, value: unknown, effect: "SHOW" | "HIDE" = "SHOW") => ({
  effect,
  condition: { scope: `#/properties/${field}`, schema: { const: value } },
});

const PERSONAL = { type: "Category", label: "Personal", elements: [control("name"), control("nickname")] };
const CONTACT = {
  type: "Category",
  label: "Contact",
  elements: [
    control("address/properties/street"),
    { type: "HorizontalLayout", elements: [control("note"), control("kind")] },
  ],
};

const categorization = (elements: unknown[], options?: Record<string, unknown>) =>
  ({ type: "Categorization", elements, ...(options ? { options } : {}) }) as any;

type Overrides = Partial<JsonFormsRendererProps>;

function mount(overrides: Overrides = {}) {
  const onChange = jest.fn();
  const onSubmit = jest.fn();
  const props: JsonFormsRendererProps = {
    schema: SCHEMA,
    data: {},
    onChange,
    onSubmit,
    uiSchema: categorization([PERSONAL, CONTACT]),
    ...overrides,
  };
  const wrap = (next: Overrides) => (
    <ErrorBoundary>
      <JsonFormsRenderer {...props} {...next} />
    </ErrorBoundary>
  );
  const view = render(wrap({}));
  return { ...view, onChange, onSubmit, update: (next: Overrides) => view.rerender(wrap(next)) };
}

const itemOf = (label: string) => screen.getByText(label, { selector: "label" }).closest(".ant-form-item") as HTMLElement;
const inputOf = (label: string) => within(itemOf(label)).getByRole("textbox") as HTMLInputElement;
const hasField = (label: string) => screen.queryByText(label, { selector: "label" }) !== null;
const flushDebounce = () => act(() => void jest.advanceTimersByTime(DEBOUNCE_MS));
const lastCallOf = (fn: jest.Mock) => fn.mock.calls[fn.mock.calls.length - 1][0];

beforeEach(() => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  registerRestorer(() => (console.error as jest.Mock).mockRestore());
  jest.useFakeTimers();
  registerRestorer(() => jest.useRealTimers());
  stubMatchMedia(false);
});

describe("JsonFormsRenderer tabs", () => {
  it("shows one tab per category and the fields of the first one", () => {
    mount({ data: { name: "Ada" } });
    const tabs = screen.getAllByRole("tab").map((tab) => tab.textContent);
    expect(tabs).toEqual(["Personal", "Contact"]);
    expect(inputOf("Name").value).toBe("Ada");
    expect(hasField("Nickname")).toBe(true);
    // the second tab is not rendered before it is selected
    expect(hasField("Street")).toBe(false);
  });

  it("is the variant of a Categorization without options", async () => {
    mount();
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: NEXT_LABEL })).toBeNull();
  });

  it("shows the fields of a category when its tab is selected: a nested scope and a horizontal layout", async () => {
    const user = setupUser({ fakeTimers: true });
    mount({ data: { address: { street: "Main" }, note: "n", kind: "k" } });
    await user.click(screen.getByRole("tab", { name: "Contact" }));
    expect(inputOf("Street").value).toBe("Main");
    expect(inputOf("Note").value).toBe("n");
    expect(inputOf("Kind").value).toBe("k");
    // the layout puts its two controls into columns of equal width
    const columns = itemOf("Note").closest(".ant-col") as HTMLElement;
    expect(columns.className).toContain("ant-col-12");
  });

  it("reports an edit of a nested field inside its object", async () => {
    const user = setupUser({ fakeTimers: true });
    const { onChange } = mount({ data: { address: { street: "Main" } } });
    await user.click(screen.getByRole("tab", { name: "Contact" }));
    await user.type(inputOf("Street"), "!");
    flushDebounce();
    expect(lastCallOf(onChange)).toEqual({ address: { street: "Main!" } });
  });

  it("names a tab by the translation of its i18n key before its label", () => {
    mount({ uiSchema: categorization([{ ...PERSONAL, i18n: I18N_KEY }]) });
    expect(screen.getByRole("tab", { name: trans(I18N_KEY) })).toBeInTheDocument();
  });

  it("names a tab with an empty string when the category has neither label nor i18n key", () => {
    mount({ uiSchema: categorization([{ type: "Category", elements: [control("name")] }]) });
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    expect(inputOf("Name")).toBeInTheDocument();
  });

  it("renders no field for a control whose scope is not in the schema, and nothing for another element type", () => {
    const category = {
      type: "Category",
      label: "Odd",
      elements: [control("missing"), { type: "VerticalLayout", elements: [control("name")] }, control("nickname")],
    };
    mount({ uiSchema: categorization([category]) });
    expect(hasField("Nickname")).toBe(true);
    expect(hasField("Name")).toBe(false);
  });

  it("falls back to the plain form for a variant it does not know", () => {
    mount({ uiSchema: categorization([PERSONAL], { variant: "accordion" }) });
    expect(screen.queryByRole("tab")).toBeNull();
    // the plain form lists every property of the schema, then the submit button
    expect(hasField("Kind")).toBe(true);
    expect(hasField("Secret")).toBe(true);
    expect(screen.getByRole("button", { name: trans("event.submit") })).toBeInTheDocument();
  });
});

describe("JsonFormsRenderer rules", () => {
  it("shows a category only when its rule matches the data", () => {
    const gated = { ...CONTACT, rule: showWhen("kind", "customer") };
    const ui = categorization([PERSONAL, gated]);
    const hidden = mount({ uiSchema: ui, data: { kind: "other" } });
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Personal"]);
    hidden.unmount();
    mount({ uiSchema: ui, data: { kind: "customer" } });
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Personal", "Contact"]);
  });

  it("shows a control only when its rule matches the data", () => {
    const category = { type: "Category", label: "Personal", elements: [control("name"), control("nickname", { rule: showWhen("kind", "customer") })] };
    const ui = categorization([category]);
    const hidden = mount({ uiSchema: ui, data: { kind: "other" } });
    expect(hasField("Name")).toBe(true);
    expect(hasField("Nickname")).toBe(false);
    hidden.unmount();
    mount({ uiSchema: ui, data: { kind: "customer" } });
    expect(hasField("Nickname")).toBe(true);
  });

  it("shows a control of a horizontal layout only when its rule matches the data", () => {
    const layout = { type: "HorizontalLayout", elements: [control("note"), control("kind", { rule: showWhen("name", "Ada") })] };
    const ui = categorization([{ type: "Category", label: "Row", elements: [layout] }]);
    const hidden = mount({ uiSchema: ui, data: { name: "Bob" } });
    expect(hasField("Note")).toBe(true);
    expect(hasField("Kind")).toBe(false);
    hidden.unmount();
    mount({ uiSchema: ui, data: { name: "Ada" } });
    expect(hasField("Kind")).toBe(true);
  });

  it("shows a category or control with a rule on a field that has no value as hidden", () => {
    const category = { type: "Category", label: "Personal", elements: [control("name", { rule: showWhen("kind", "customer") })] };
    mount({ uiSchema: categorization([category]), data: {} });
    expect(hasField("Name")).toBe(false);
  });

  // COV-DEF-047: the effect of a rule is ignored, a HIDE rule shows the element when its condition is met (plans/coverage-defects.md)
  describe.each([
    { condition: "not met", kind: "customer", visible: true },
    { condition: "met", kind: "internal", visible: false },
  ])("a rule with the effect HIDE, condition $condition", ({ kind, visible }) => {
    const hideRule = showWhen("kind", "internal", "HIDE");
    const ui = categorization([{ type: "Category", label: "Personal", elements: [control("name"), control("nickname", { rule: hideRule })] }]);
    beforeEach(() => {
      mount({ uiSchema: ui, data: { kind } });
    });

    it("shows the other control", () => {
      expect(hasField("Name")).toBe(true);
    });

    it.failing(`COV-DEF-047 ${visible ? "keeps" : "hides"} the control`, () => {
      expect(hasField("Nickname")).toBe(visible);
    });
  });

  // COV-DEF-050: a rule's scope with a nested path is not resolved (plans/coverage-defects.md)
  describe.each([
    { role: "guest", visible: false },
    { role: "admin", visible: true },
  ])("a rule on a nested field holding $role", ({ role, visible }) => {
    const rule = { effect: "SHOW", condition: { scope: "#/properties/profile/properties/role", schema: { const: "admin" } } };
    const ui = categorization([{ type: "Category", label: "Personal", elements: [control("name"), control("secret", { rule })] }]);
    beforeEach(() => {
      mount({ uiSchema: ui, data: { profile: { role } } });
    });

    it("shows the other control", () => {
      expect(hasField("Name")).toBe(true);
    });

    const check = () => expect(hasField("Secret")).toBe(visible);
    // the guest case is already right today; only the admin case shows the defect
    if (visible) {
      it.failing("COV-DEF-050 shows the control", check);
    } else {
      it("hides the control", check);
    }
  });
});

describe("JsonFormsRenderer stepper", () => {
  const stepper = (categories: unknown[] = [PERSONAL, CONTACT]) => categorization(categories, { variant: "stepper" });

  it("shows the steps with the count of the fields of each and the first category", () => {
    mount({ uiSchema: stepper([PERSONAL, { type: "Category", label: "Single", elements: [control("kind")] }, { type: "Category", label: "Empty", elements: [] }]) });
    const steps = document.querySelectorAll(".ant-steps-item");
    const textOf = (step: Element, part: string) => step.querySelector(`.ant-steps-item-${part}`)?.textContent ?? null;
    expect(Array.from(steps).map((step) => [textOf(step, "title"), textOf(step, "description")])).toEqual([
      ["Personal", "2 fields"],
      ["Single", "1 field"],
      ["Empty", null],
    ]);
    expect(hasField("Name")).toBe(true);
    expect(screen.getByRole("button", { name: PREVIOUS_LABEL })).toBeDisabled();
    expect(screen.getByRole("button", { name: NEXT_LABEL })).toBeEnabled();
  });

  it("titles a step by the translation of the i18n key of its category", () => {
    mount({ uiSchema: stepper([{ ...PERSONAL, i18n: I18N_KEY }]) });
    expect(document.querySelector(".ant-steps-item-title")?.textContent).toBe(trans(I18N_KEY));
  });

  it("goes to the next category and back, and submits on the last step", async () => {
    const user = setupUser({ fakeTimers: true });
    const { onSubmit } = mount({ data: { name: "Ada" }, uiSchema: stepper() });
    await user.click(screen.getByRole("button", { name: NEXT_LABEL }));
    expect(hasField("Street")).toBe(true);
    expect(hasField("Name")).toBe(false);
    expect(screen.queryByRole("button", { name: NEXT_LABEL })).toBeNull();
    await user.click(screen.getByRole("button", { name: PREVIOUS_LABEL }));
    expect(hasField("Name")).toBe(true);
    await user.click(screen.getByRole("button", { name: NEXT_LABEL }));
    expect(onSubmit).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: STEP_SUBMIT_LABEL }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("goes back to the first step after a submit when the form is reset afterwards", async () => {
    const user = setupUser({ fakeTimers: true });
    const { onSubmit } = mount({ data: { name: "Ada" }, uiSchema: stepper(), resetAfterSubmit: true });
    await user.click(screen.getByRole("button", { name: NEXT_LABEL }));
    await user.click(screen.getByRole("button", { name: STEP_SUBMIT_LABEL }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(hasField("Name")).toBe(true);
    expect(screen.getByRole("button", { name: PREVIOUS_LABEL })).toBeDisabled();
  });

  it("skips a category whose rule does not match", () => {
    const gated = { ...CONTACT, rule: showWhen("kind", "customer") };
    mount({ data: { kind: "other" }, uiSchema: stepper([PERSONAL, gated]) });
    expect(document.querySelectorAll(".ant-steps-item")).toHaveLength(1);
    // the only step is the last one: it offers submit, not next
    expect(screen.queryByRole("button", { name: NEXT_LABEL })).toBeNull();
    expect(screen.getByRole("button", { name: STEP_SUBMIT_LABEL })).toBeInTheDocument();
  });

  describe("when the rule of the current category stops matching", () => {
    const gated = { ...CONTACT, rule: showWhen("kind", "customer") };
    let update: (next: Overrides) => void;
    beforeEach(async () => {
      const user = setupUser({ fakeTimers: true });
      ({ update } = mount({ data: { kind: "customer" }, uiSchema: stepper([PERSONAL, gated]) }));
      await user.click(screen.getByRole("button", { name: NEXT_LABEL }));
    });

    it("shows the category before the data changes", () => {
      expect(hasField("Street")).toBe(true);
    });

    describe("after the data changed", () => {
      beforeEach(() => {
        update({ data: { kind: "other" } });
      });

      // COV-DEF-046: a step that is hidden while it is the current one makes the render fail (plans/coverage-defects.md)
      it.failing("COV-DEF-046 does not fail the render and shows a category that is still visible", () => {
        expect(screen.queryByRole("button", { name: RETRY_LABEL })).toBeNull();
        expect(hasField("Name")).toBe(true);
      });
    });
  });
});

describe("JsonFormsRenderer in a categorization", () => {
  // COV-DEF-048: a categorization shows the data of the props, not the typed one, until the app returns it (plans/coverage-defects.md)
  describe("typing one character into a field", () => {
    const TYPED = "A";
    let onChange: jest.Mock;
    beforeEach(async () => {
      const user = setupUser({ fakeTimers: true });
      ({ onChange } = mount({ data: { name: "" } }));
      await user.type(inputOf("Name"), TYPED);
    });

    it("reports the typed text to the app once after the debounce", () => {
      expect(onChange).not.toHaveBeenCalled();
      flushDebounce();
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(lastCallOf(onChange)).toEqual({ name: TYPED });
    });

    it.failing("COV-DEF-048 shows the typed text at once", () => {
      expect(inputOf("Name").value).toBe(TYPED);
    });
  });

  describe("a control with options.multi", () => {
    const multi = control("note", { options: { multi: true } });
    beforeEach(() => {
      mount({ uiSchema: categorization([{ type: "Category", label: "Text", elements: [multi] }]), data: { note: "line" } });
    });

    it("renders the field", () => {
      expect(inputOf("Note").value).toBe("line");
    });

    // COV-DEF-804: options.multi of a control inside a category is ignored, the field stays single line (plans/coverage-defects.md)
    it.failing("COV-DEF-804 renders the field as a textarea", () => {
      expect(inputOf("Note").tagName).toBe("TEXTAREA");
    });
  });

  it("shows the description of the focused field and validates it on blur", async () => {
    const user = setupUser({ fakeTimers: true });
    const schema = { ...SCHEMA, properties: { ...SCHEMA.properties, name: { type: "string", title: "Name", description: "Your name" } } };
    mount({ schema, data: { name: "" } });
    await user.click(inputOf("Name"));
    expect(screen.getByText("Your name")).toBeInTheDocument();
    await user.tab();
    expect(within(itemOf("Name")).getByText("This field is required")).toBeInTheDocument();
  });
});
