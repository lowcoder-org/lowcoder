// The "rjsf" form type of the JSON Schema Form comp: the schema reaches react-jsonschema-form through the comp's own
// templates (ObjectFieldTemplate, ArrayFieldTemplate), widgets (date, searchable select), error messages and submit button.
// Mounted through the real instance hook (renderCompView), so data typed in the form comes back as the comp's `data`.
import "comps";
import copy from "copy-to-clipboard";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { customAction } from "lowcoder-core";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { JsonSchemaFormComp } from "comps/comps/jsonSchemaFormComp/jsonSchemaFormComp";
import { renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { stubElementSizes, stubMatchMedia } from "test/browser.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";

jest.mock("copy-to-clipboard");

/** The submit event of the comp copies this text, so a test can see whether the event fired. */
const SUBMIT_MARKER = "submitted";
const SUBMIT_EVENT = [{ name: "submit", handler: { compType: "copyToClipboard", comp: { value: SUBMIT_MARKER } } }];
const submitCount = () => (copy as unknown as jest.Mock).mock.calls.filter((args) => args[0] === SUBMIT_MARKER).length;
const SUBMIT_LABEL = trans("event.submit");
/** A test that drives a date picker, a select or a list of fields through user-event, which takes seconds on a busy machine under coverage. */
const USER_DRIVEN_WIDGET_TIMEOUT_MS = 30_000;

const json = (value: unknown) => JSON.stringify(value);
const NO_UI = json({});
const NO_ERRORS = json({});

type FormValue = Record<string, unknown>;
async function renderForm(schema: unknown, data: unknown, extra: FormValue = {}) {
  return renderCompView(JsonSchemaFormComp, {
    schema: json(schema),
    data: json(data),
    uiSchema: NO_UI,
    // the comp's default error schema is an example text that every form without one shows (COV-DEF-802): tests set none
    errorSchema: NO_ERRORS,
    onEvent: SUBMIT_EVENT,
    ...extra,
  } as any);
}
const submit = (user: ReturnType<typeof setupUser>) => user.click(screen.getByRole("button", { name: SUBMIT_LABEL }));
/** The column of the form's grid that holds a field: the nearest ancestor `ant-col` that is not part of the form item itself. */
const columnOf = (input: Element) => {
  let node = input.parentElement;
  while (node && !(node.classList.contains("ant-col") && !node.className.includes("ant-form-item"))) {
    node = node.parentElement;
  }
  return node as HTMLElement;
};
const dataOf = (rendered: Awaited<ReturnType<typeof renderForm>>) => rendered.comp().exposingValues.data;

beforeEach(() => {
  stubMatchMedia(false);
});

describe("JsonSchemaFormComp error messages", () => {
  const SCHEMA = {
    type: "object",
    properties: {
      needed: { type: "string", title: "needed" },
      big: { type: "number", title: "big", maximum: 5 },
      small: { type: "number", title: "small", minimum: 5 },
      under: { type: "number", title: "under", exclusiveMaximum: 5 },
      over: { type: "number", title: "over", exclusiveMinimum: 5 },
      even: { type: "number", title: "even", multipleOf: 2 },
      short: { type: "string", title: "short", minLength: 3 },
      long: { type: "string", title: "long", maxLength: 3 },
      code: { type: "string", title: "code", pattern: "^[0-9]+$" },
      mail: { type: "string", title: "mail", format: "uuid" },
      kind: { type: "string", title: "kind", enum: ["a", "b"] },
    },
    required: ["needed"],
  };
  const DATA = { big: 9, small: 1, under: 7, over: 3, even: 3, short: "ab", long: "abcd", code: "x1", mail: "nope", kind: "z" };

  it.each([
    { field: "needed", message: "Required" },
    { field: "big", message: "The Maximum Value is 5" },
    { field: "small", message: "The Minimum Value is 5" },
    { field: "under", message: "Should Be Less Than 5" },
    { field: "over", message: "Should Be Greater Than 5" },
    { field: "even", message: "Should Be a Multiple of 2" },
    { field: "short", message: "At Least 3 Characters" },
    { field: "long", message: "At Most 3 Characters" },
    { field: "code", message: "Should Match the Pattern ^[0-9]+$" },
    { field: "mail", message: "Should Match the Format uuid" },
  ])("a submit with $field in error shows '$message' with the field and does not fire the event", async ({ field, message }) => {
    const user = setupUser();
    const rendered = await renderForm(SCHEMA, DATA);
    await rendered.settle();
    await submit(user);
    const errorOf = () => rendered.view.container.querySelector(`#root_${field}__error`) as HTMLElement;
    await waitFor(() => expect(errorOf()).not.toBeNull());
    console.log(`[jsonSchemaFormComp] ${field}: ${errorOf().textContent}`);
    expect(errorOf()).toHaveTextContent(message);
    expect(submitCount()).toBe(0);
  });

  it("keeps the message of the validator for a keyword it does not translate", async () => {
    const user = setupUser();
    const rendered = await renderForm(SCHEMA, DATA);
    await rendered.settle();
    await submit(user);
    await waitFor(() => expect(rendered.view.container.querySelector("#root_kind__error")).not.toBeNull());
    expect(rendered.view.container.querySelector("#root_kind__error")).toHaveTextContent("must be equal to one of the allowed values");
  });

  it("shows the errors the app provides in the error schema next to the field", async () => {
    const rendered = await renderForm(
      { type: "object", properties: { name: { type: "string", title: "name" }, age: { type: "number", title: "age" } } },
      { name: "x" },
      { errorSchema: json({ __errors: "Whole form bad", name: { __errors: ["Name taken"] }, age: 5, blank: null }) }
    );
    await rendered.settle();
    expect(rendered.view.container.querySelector("#root_name__error")).toHaveTextContent("Name taken");
    expect(rendered.view.container.querySelector("#root_age__error")).toBeNull();
  });

  it("accepts an error schema whose root errors are a list and a field entry without errors", async () => {
    const rendered = await renderForm(
      { type: "object", properties: { name: { type: "string", title: "name" } } },
      { name: "x" },
      { errorSchema: json({ __errors: ["one", 2], name: {} }) }
    );
    await rendered.settle();
    expect(rendered.view.container.querySelector("#root_name__error")).toBeNull();
  });
});

describe("JsonSchemaFormComp submit", () => {
  const SCHEMA = { type: "object", title: "Sign up", properties: { name: { type: "string", title: "name" } } };

  it("shows the title of the schema and fires the submit event for valid data", async () => {
    const user = setupUser();
    const rendered = await renderForm(SCHEMA, { name: "Ada" });
    expect(screen.getByRole("heading", { name: "Sign up" })).toBeInTheDocument();
    await submit(user);
    await waitFor(() => expect(submitCount()).toBe(1));
  });

  it("labels the button with the text of ui:submitButtonOptions and passes its props", async () => {
    const rendered = await renderForm(SCHEMA, { name: "Ada" }, {
      uiSchema: json({ "ui:submitButtonOptions": { submitText: "Go!", props: { disabled: true, className: "custom-submit" } } }),
    });
    const button = screen.getByRole("button", { name: "Go!" });
    expect(button).toBeDisabled();
    expect(button).toHaveClass("custom-submit");
    expect(rendered.view.container.querySelector("button[type=submit]")).toBe(button);
  });

  it("hides the button when ui:submitButtonOptions asks for norender", async () => {
    const rendered = await renderForm(SCHEMA, { name: "Ada" }, { uiSchema: json({ "ui:submitButtonOptions": { norender: true } }) });
    const button = rendered.view.container.querySelector("button[type=submit]") as HTMLElement;
    expect(button).not.toBeNull();
    expect(button).not.toBeVisible();
  });
});

describe("JsonSchemaFormComp data conversion", () => {
  it("exposes the data converted to the types of the schema", async () => {
    const schema = {
      type: "object",
      properties: {
        text: { type: "string" },
        count: { type: "number" },
        whole: { type: "integer" },
        flag: { type: "boolean" },
        nothing: { type: "null" },
        any: {},
        inner: { type: "object", properties: { n: { type: "number" } } },
        free: { type: "object" },
        list: { type: "array", items: { type: "string" } },
        empty: { type: "number" },
      },
    };
    const rendered = await renderForm(schema, {
      text: 12,
      count: "3.5",
      whole: "7.9",
      flag: "true",
      nothing: 1,
      any: { keep: true },
      inner: { n: "4" },
      free: { x: 1 },
      list: ["a"],
      empty: "",
    });
    await rendered.settle();
    console.log("[jsonSchemaFormComp] exposed data:", JSON.stringify(dataOf(rendered)));
    expect(dataOf(rendered)).toEqual({
      text: "12",
      count: 3.5,
      whole: 7,
      flag: true,
      nothing: null,
      any: { keep: true },
      inner: { n: 4 },
      free: { x: 1 },
      list: ["a"],
      empty: undefined,
    });
  });

  it("types into a field and exposes the typed value", async () => {
    const user = setupUser();
    const rendered = await renderForm({ type: "object", properties: { name: { type: "string", title: "name" } } }, { name: "" });
    await user.type(rendered.view.container.querySelector("#root_name") as HTMLElement, "Ada");
    await waitFor(() => expect(dataOf(rendered)).toEqual({ name: "Ada" }));
  });
});

describe("JsonSchemaFormComp searchable select widget", () => {
  const SCHEMA = { type: "object", properties: { city: { type: "string", title: "city", enum: ["Berlin", "Bern", "Rome"] } } };
  const UI = json({ city: { "ui:widget": "searchableSelect", "ui:placeholder": "Pick a city" } });

  it("shows the placeholder, filters the options by what is typed and selects one", async () => {
    const user = setupUser();
    const rendered = await renderForm(SCHEMA, {}, { uiSchema: UI });
    const select = screen.getByRole("combobox");
    expect(screen.getByText("Pick a city")).toBeInTheDocument();
    await user.click(select);
    await user.type(select, "Rom");
    await user.click(await screen.findByTitle("Rome"));
    await waitFor(() => expect(dataOf(rendered)).toEqual({ city: "Rome" }));
    expect(screen.queryByTitle("Berlin")).toBeNull();
  }, USER_DRIVEN_WIDGET_TIMEOUT_MS);

  it("shows the value of the data and is disabled when the field is read only", async () => {
    await renderForm(SCHEMA, { city: "Bern" }, { uiSchema: json({ city: { "ui:widget": "searchableSelect", "ui:readonly": true } }) });
    expect(screen.getByTitle("Bern")).toBeInTheDocument();
    expect(screen.getByRole("combobox")).toBeDisabled();
  });
});

describe("JsonSchemaFormComp date widgets", () => {
  const DAY = "2026-03-04";
  const SCHEMA = {
    type: "object",
    properties: {
      day: { type: "string", title: "day", format: "date" },
      moment: { type: "string", title: "moment", format: "date-time" },
    },
  };

  it("shows the days of the data in the date pickers", async () => {
    const rendered = await renderForm(SCHEMA, { day: DAY, moment: `${DAY}T10:00:00.000Z` });
    expect((rendered.view.container.querySelector("#root_day") as HTMLInputElement).value).toBe(DAY);
    expect((rendered.view.container.querySelector("#root_moment") as HTMLInputElement).value).toContain(DAY);
  });

  it("takes a picked day as YYYY-MM-DD", async () => {
    const user = setupUser();
    const rendered = await renderForm(SCHEMA, { day: "2026-03-01" });
    await user.click(rendered.view.container.querySelector("#root_day") as HTMLElement);
    await user.click(document.querySelector(`td[title="${DAY}"]`) as HTMLElement);
    await waitFor(() => expect((dataOf(rendered) as FormValue).day).toBe(DAY));
  }, USER_DRIVEN_WIDGET_TIMEOUT_MS);

  it("does not open a read only date picker and disables it", async () => {
    const rendered = await renderForm(SCHEMA, { day: DAY }, { uiSchema: json({ day: { "ui:readonly": true } }) });
    expect(rendered.view.container.querySelector("#root_day")).toBeDisabled();
  });
});

describe("JsonSchemaFormComp templates", () => {
  beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    registerRestorer(() => (console.error as jest.Mock).mockRestore());
  });

  const NESTED = {
    type: "object",
    title: "Order",
    description: "Describes the order",
    properties: {
      customer: {
        type: "object",
        title: "Customer",
        properties: {
          name: { type: "string", title: "Customer name" },
          city: { type: "string", title: "City" },
        },
      },
      items: {
        type: "array",
        title: "Items",
        items: {
          type: "object",
          properties: { sku: { type: "string", title: "SKU" } },
        },
      },
      note: { type: "string", title: "Note" },
    },
  };
  const DATA = { customer: { name: "Ada", city: "Berlin" }, items: [{ sku: "A1" }, { sku: "B2" }], note: "hi" };

  it("renders the sections of a nested schema with their titles, values and an array with an add button", async () => {
    const rendered = await renderForm(NESTED, DATA);
    expect(screen.getByText("Customer", { selector: "legend" })).toBeInTheDocument();
    expect((rendered.view.container.querySelector("#root_customer_name") as HTMLInputElement).value).toBe("Ada");
    expect((rendered.view.container.querySelector("#root_items_0_sku") as HTMLInputElement).value).toBe("A1");
    expect((rendered.view.container.querySelector("#root_items_1_sku") as HTMLInputElement).value).toBe("B2");
    expect(screen.getByRole("button", { name: /Add Item/ })).toBeInTheDocument();
  });

  /** The inputs of the items of the array and the buttons of one item's column (the move and delete buttons follow the fields). */
  function arrayParts(rendered: Awaited<ReturnType<typeof renderForm>>) {
    const input = (index: number) => rendered.view.container.querySelector(`#root_items_${index}_sku`) as HTMLInputElement | null;
    return {
      skus: () => [0, 1, 2].map((index) => input(index)?.value ?? null),
      buttonsOf: (index: number) => {
        let node = input(index)!.parentElement as HTMLElement;
        while (within(node).queryAllByRole("button").length === 0) {
          node = node.parentElement as HTMLElement;
        }
        return within(node).getAllByRole("button");
      },
      labelOf: (button: HTMLElement) => button.querySelector(".anticon")?.getAttribute("aria-label"),
    };
  }

  it("reports an edit inside a section as the section's object with the other fields kept", async () => {
    const user = setupUser();
    const rendered = await renderForm(NESTED, DATA);
    await user.type(rendered.view.container.querySelector("#root_customer_name") as HTMLElement, "!");
    await waitFor(() => expect((dataOf(rendered) as any).customer).toEqual({ name: "Ada!", city: "Berlin" }));
  }, USER_DRIVEN_WIDGET_TIMEOUT_MS);

  it("names a property of a section whose type it has no field for and logs it", async () => {
    const rendered = await renderForm(
      { type: "object", properties: { group: { type: "object", title: "Group", properties: { odd: { title: "Odd" }, ok: { type: "string", title: "Ok" } } } } },
      {}
    );
    expect(screen.getByText("Unsupported field type:", { exact: false })).toBeInTheDocument();
    expect(rendered.view.container.querySelector("#root_group_ok")).not.toBeNull();
    expect(console.error).toHaveBeenCalledWith("No renderer found for field type: undefined");
  });

  it("adds an empty item at the end", async () => {
    const user = setupUser();
    const rendered = await renderForm(NESTED, DATA);
    const { skus } = arrayParts(rendered);
    await user.click(screen.getByRole("button", { name: /Add Item/ }));
    await waitFor(() => expect(skus()).toEqual(["A1", "B2", ""]));
  }, USER_DRIVEN_WIDGET_TIMEOUT_MS);

  it("offers move down to the first item, move up to the last, and delete to both", async () => {
    const rendered = await renderForm(NESTED, DATA);
    const { buttonsOf, labelOf } = arrayParts(rendered);
    expect(buttonsOf(0).map(labelOf)).toEqual(["arrow-down", "delete"]);
    expect(buttonsOf(1).map(labelOf)).toEqual(["arrow-up", "delete"]);
  });

  it("moves an item up", async () => {
    const user = setupUser();
    const rendered = await renderForm(NESTED, DATA);
    const { skus, buttonsOf } = arrayParts(rendered);
    await user.click(buttonsOf(1)[0]);
    await waitFor(() => expect(skus()).toEqual(["B2", "A1", null]));
  }, USER_DRIVEN_WIDGET_TIMEOUT_MS);

  it("moves an item down", async () => {
    const user = setupUser();
    const rendered = await renderForm(NESTED, DATA);
    const { skus, buttonsOf } = arrayParts(rendered);
    await user.click(buttonsOf(0)[0]);
    await waitFor(() => expect(skus()).toEqual(["B2", "A1", null]));
  }, USER_DRIVEN_WIDGET_TIMEOUT_MS);

  it("removes an item and exposes the remaining ones", async () => {
    const user = setupUser();
    const rendered = await renderForm(NESTED, DATA);
    const { skus, buttonsOf } = arrayParts(rendered);
    await user.click(buttonsOf(0)[1]);
    await waitFor(() => expect(skus()).toEqual(["B2", null, null]));
    await waitFor(() => expect((dataOf(rendered) as any).items).toEqual([{ sku: "B2" }]));
  }, USER_DRIVEN_WIDGET_TIMEOUT_MS);

  it("offers no add button when the array has reached maxItems", async () => {
    await renderForm(
      { type: "object", properties: { tags: { type: "array", title: "Tags", maxItems: 1, items: { type: "object", properties: { t: { type: "string" } } } } } },
      { tags: [{ t: "x" }] }
    );
    expect(screen.queryByRole("button", { name: /Add Item/ })).toBeNull();
  });

  it("renders a description given for the whole form", async () => {
    await renderForm({ type: "object", description: "Whole form text", properties: { a: { type: "string", title: "A" } } }, {});
    expect(screen.getAllByText("Whole form text").length).toBeGreaterThan(0);
  });

  it("lets an object add properties when additionalProperties is allowed", async () => {
    const user = setupUser();
    const rendered = await renderForm({ type: "object", additionalProperties: { type: "string" } }, { first: "1" });
    const add = rendered.view.container.querySelector(".object-property-expand") as HTMLElement;
    expect(add).not.toBeNull();
    await user.click(add);
    await waitFor(() => expect(Object.keys(dataOf(rendered) as object).length).toBe(2));
  });

  describe("with a container of a given width", () => {
    it.each([
      { width: 1300, span: 8 },
      { width: 1000, span: 12 },
      { width: 800, span: 12 },
      { width: 600, span: 24 },
      { width: 300, span: 24 },
    ])("gives a field of a flat schema $span columns of 24 at $width px", async ({ width, span }) => {
      stubElementSizes(width);
      const rendered = await renderForm({ type: "object", properties: { a: { type: "string", title: "A" }, b: { type: "string", title: "B" } } }, {});
      await rendered.settle();
      const col = columnOf(rendered.view.container.querySelector("#root_a") as HTMLElement);
      expect(col.className).toContain(`ant-col-${span}`);
    });

    it("takes the column spans of ui:colSpan, a number or a table by width", async () => {
      stubElementSizes(1300);
      const rendered = await renderForm(
        { type: "object", properties: { a: { type: "string", title: "A" }, b: { type: "string", title: "B" }, c: { type: "string", title: "C" } } },
        {},
        { uiSchema: json({ a: { "ui:colSpan": 6 }, b: { "ui:colSpan": { xl: 4, lg: 5 } }, c: { "ui:colSpan": { lg: 9 } } }) }
      );
      await rendered.settle();
      const spanOf = (id: string) => columnOf(rendered.view.container.querySelector(`#root_${id}`) as HTMLElement).className;
      expect(spanOf("a")).toContain("ant-col-6");
      expect(spanOf("b")).toContain("ant-col-4");
      // a table without an entry for the width falls through to the next smaller one: nothing set here for xl gives lg
      expect(spanOf("c")).toContain("ant-col-9");
    });

    it("falls back to 24 columns when ui:colSpan has no entry for the width", async () => {
      stubElementSizes(400);
      const rendered = await renderForm(
        { type: "object", properties: { a: { type: "string", title: "A" } } },
        {},
        { uiSchema: json({ a: { "ui:colSpan": { xl: 4 } } }) }
      );
      await rendered.settle();
      const col = columnOf(rendered.view.container.querySelector("#root_a") as HTMLElement);
      expect(col.className).toContain("ant-col-24");
    });
  });
});

describe("JsonSchemaFormComp property view", () => {
  it.each(["rjsf", "jsonforms"])("offers the schema, UI schema and data editors for the %s form type", async (formType) => {
    await renderPropertyView(JsonSchemaFormComp, { formType } as any);
    expect(screen.getByText(sectionNames.basic)).toBeInTheDocument();
    expect(screen.getByText(`${trans("jsonSchemaForm.jsonSchema")} (`, { exact: false })).toBeInTheDocument();
    expect(screen.getAllByText("Documentation").length).toBeGreaterThan(0);
    // the error schema editor belongs to the rjsf form type only
    expect(screen.queryByText(trans("jsonSchemaForm.errorSchema")) !== null).toBe(formType === "rjsf");
  });

  it("shows only the logic sections in the logic mode and only the layout sections in the layout mode", async () => {
    const logic = await renderPropertyView(JsonSchemaFormComp, {} as any, { editorModeStatus: "logic" });
    expect(screen.getByText(sectionNames.interaction)).toBeInTheDocument();
    expect(screen.queryByText(sectionNames.layout)).toBeNull();
    logic.view.unmount();
    await renderPropertyView(JsonSchemaFormComp, {} as any, { editorModeStatus: "layout" });
    expect(screen.queryByText(sectionNames.interaction)).toBeNull();
    expect(screen.getByText(sectionNames.layout)).toBeInTheDocument();
    expect(screen.getAllByText(sectionNames.style).length).toBeGreaterThan(0);
  });

  it("offers the vertical scrollbar option only while the height is fixed", async () => {
    const fixed = await renderPropertyView(JsonSchemaFormComp, { autoHeight: "fixed" } as any, { editorModeStatus: "layout" });
    expect(screen.queryByText(trans("prop.showVerticalScrollbar"))).not.toBeNull();
    fixed.view.unmount();
    await renderPropertyView(JsonSchemaFormComp, { autoHeight: "auto" } as any, { editorModeStatus: "layout" });
    expect(screen.queryByText(trans("prop.showVerticalScrollbar"))).toBeNull();
  });
});

describe("JsonSchemaFormComp methods and auto height", () => {
  it("is auto height when its height setting is auto", async () => {
    const auto = await renderForm({ type: "object", properties: {} }, {}, { autoHeight: "auto" });
    expect(auto.comp().autoHeight()).toBe(true);
    const fixed = await renderForm({ type: "object", properties: {} }, {}, { autoHeight: "fixed" });
    expect(fixed.comp().autoHeight()).toBe(false);
  });

  const callSubmitMethod = (rendered: Awaited<ReturnType<typeof renderForm>>) =>
    act(async () => {
      rendered.dispatch(customAction({ type: "execute", methodName: "submit", params: [] }, false));
      // the method answers with the promise of the event, which settles after the handlers ran
      await Promise.resolve();
    });

  it("exposes a submit method that fires the submit event", async () => {
    const rendered = await renderForm({ type: "object", properties: {} }, {});
    expect((rendered.comp() as any).getMethodConfig().map((m: { name: string }) => m.name)).toContain("submit");
    await callSubmitMethod(rendered);
    await waitFor(() => expect(submitCount()).toBe(1));
  });

  it("resets the data to the pre-filled data after the submit method when resetAfterSubmit is on", async () => {
    const schema = { type: "object", properties: { name: { type: "string" } } };
    const rendered = await renderForm(schema, { name: "start" }, { resetAfterSubmit: true });
    await act(async () => {
      (rendered.comp() as any).children.data.getView().onChange({ name: "typed" });
    });
    await rendered.settle();
    expect(dataOf(rendered)).toEqual({ name: "typed" });
    await callSubmitMethod(rendered);
    await waitFor(() => expect(dataOf(rendered)).toEqual({ name: "start" }));
  });
});

describe("JsonSchemaFormComp, a schema with an object next to plain fields", () => {
  const SCHEMA = {
    type: "object",
    properties: {
      title: { type: "string", title: "Title" },
      group: { type: "object", title: "Group", properties: { inner: { type: "string", title: "Inner" } } },
    },
  };
  let rendered: Awaited<ReturnType<typeof renderForm>>;
  beforeEach(async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    rendered = await renderForm(SCHEMA, { title: "t", group: { inner: "i" } });
  });
  afterEach(() => (console.error as jest.Mock).mockRestore());

  it("renders the fields of the object", () => {
    expect((rendered.view.container.querySelector("#root_group_inner") as HTMLInputElement).value).toBe("i");
  });

  // COV-DEF-801: a plain field beside an object field is not rendered (plans/coverage-defects.md)
  it.failing("COV-DEF-801 renders the plain field too", () => {
    expect(rendered.view.container.querySelector("#root_title")).not.toBeNull();
  });
});

describe("JsonSchemaFormComp, a form without an error schema", () => {
  const SCHEMA = { type: "object", properties: { name: { type: "string", title: "name" } } };
  const EXAMPLE_ERROR = "Custom error message for the entire form";
  let rendered: Awaited<ReturnType<typeof renderCompView>>;
  beforeEach(async () => {
    rendered = await renderCompView(JsonSchemaFormComp, { schema: json(SCHEMA), data: json({ name: "x" }), uiSchema: NO_UI } as any);
  });

  it("renders the field", () => {
    expect(rendered.view.container.querySelector("#root_name")).not.toBeNull();
  });

  // COV-DEF-802: the example text of the error schema editor is shown as an error to the users of every form (plans/coverage-defects.md)
  it.failing("COV-DEF-802 shows no error", () => {
    expect(screen.queryByText(EXAMPLE_ERROR)).toBeNull();
  });
});
