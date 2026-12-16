import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { AutoCompleteComp } from "comps/comps/autoCompleteComp/autoCompleteComp";
import { convertAutoCompleteData } from "comps/comps/autoCompleteComp/autoCompleteConstants";
import { renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { callMethod, installEventRecorder, mountLinked, scriptedEvents } from "test/inputComps/inputEvents.test.helpers";

const LABEL = "City";
const ITEMS = [
  { value: "1-paris", label: "Paris" },
  { value: "2-porto", label: "Porto" },
  { value: "3-berlin", label: "Berlin" },
];
const ITEMS_JSON = JSON.stringify(ITEMS);
const MIN_LENGTH = 4;
const DRAIN_MS = 300;
const PICK_PAUSE_MS = 200;

const field = () => screen.getByRole("combobox") as HTMLInputElement;
const exposed = (rendered: { comp: () => any }) => rendered.comp().exposingValues;
/** The options of the open dropdown; antd keeps the last list in a hidden dropdown when nothing matches, which is "no options". */
const listed = () =>
  document.querySelector(".ant-select-dropdown:not(.ant-select-dropdown-hidden)")
    ? Array.from(document.querySelectorAll(".ant-select-item-option")).map((node) => node.textContent)
    : [];
const pick = (label: string) =>
  fireEvent.click(Array.from(document.querySelectorAll(".ant-select-item-option")).find((node) => node.textContent === label)!);

describe("convertAutoCompleteData", () => {
  it("turns the empty string into no items and keeps a valid list", () => {
    expect(convertAutoCompleteData("")).toEqual([]);
    expect(convertAutoCompleteData(ITEMS)).toEqual(ITEMS);
  });

  it("falls back to no items for an undefined value and rejects entries without string label and value", () => {
    expect(convertAutoCompleteData(undefined)).toEqual([]);
    expect(() => convertAutoCompleteData([{ value: 1, label: "x" }])).toThrow();
    expect(() => convertAutoCompleteData([{ value: "1", label: 2 }])).toThrow();
    expect(() => convertAutoCompleteData("text")).toThrow();
  });
});

describe("AutoCompleteComp model", () => {
  it("exposes value, valueInItems, selectedOption, placeholder and required; starts empty", async () => {
    const mounted = await mountLinked(AutoCompleteComp, { placeholder: "city" });
    expect(mounted.comp().exposingValues).toMatchObject({ value: "", valueInItems: false, selectedOption: {}, placeholder: "city", required: false });
  });

  it("is always auto-height", async () => {
    const mounted = await mountLinked(AutoCompleteComp, {});
    expect((mounted.comp() as any).autoHeight()).toBe(true);
  });

  it("setValue, clearValue and the input methods are exposed; setSelectedOption sets the option", async () => {
    const mounted = await mountLinked(AutoCompleteComp, {});
    callMethod(mounted.dispatch, "setValue", "Paris");
    expect(mounted.comp().exposingValues.value).toBe("Paris");
    callMethod(mounted.dispatch, "setSelectedOption", ITEMS[0]);
    expect(mounted.comp().exposingValues.selectedOption).toEqual(ITEMS[0]);
    callMethod(mounted.dispatch, "clearValue");
    expect(mounted.comp().exposingValues.value).toBe("");
    const names = (mounted.comp() as any).getMethodConfig().map((method: { name: string }) => method.name);
    expect(names).toEqual(expect.arrayContaining(["focus", "blur", "select", "setSelectionRange"]));
  });

  it.each([
    { name: "empty and required", config: { required: true }, text: "", invalid: true },
    { name: "shorter than minLength", config: { minLength: MIN_LENGTH }, text: "ab", invalid: true },
    { name: "long enough", config: { minLength: MIN_LENGTH }, text: "abcd", invalid: false },
    { name: "with a custom rule", config: { customRule: "bad" }, text: "abcd", invalid: true },
  ])("is invalid=$invalid for text that is $name", async ({ config, text, invalid }) => {
    const mounted = await mountLinked(AutoCompleteComp, config);
    callMethod(mounted.dispatch, "setValue", text);
    expect(mounted.comp().exposingValues.invalid).toBe(invalid);
  });
});

describe("AutoCompleteComp view", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    act(() => {
      jest.advanceTimersByTime(DRAIN_MS);
    });
    jest.useRealTimers();
  });

  it("shows a value set by a script, a clear button and the label", async () => {
    const rendered = await renderCompView(AutoCompleteComp, { label: { text: LABEL }, items: ITEMS_JSON });
    callMethod(rendered.dispatch, "setValue", "Paris");
    await waitFor(() => expect(field()).toHaveValue("Paris"));
    expect(document.querySelector(".ant-select-clear, .ant-input-clear-icon")).not.toBeNull();
    expect(screen.getByText(LABEL)).toBeInTheDocument();
  });

  it("filters the options by the typed text ignoring case, by label only", async () => {
    const user = setupUser({ fakeTimers: true });
    await renderCompView(AutoCompleteComp, { items: ITEMS_JSON });
    await user.type(field(), "p");
    await waitFor(() => expect(listed()).toEqual(["Paris", "Porto"]));
    await user.clear(field());
    await user.type(field(), "PAR");
    await waitFor(() => expect(listed()).toEqual(["Paris"]));
    await user.clear(field());
    await user.type(field(), "2-por");
    await waitFor(() => expect(listed()).toEqual([]));
  });

  it("matches case when ignoreCase is off", async () => {
    const user = setupUser({ fakeTimers: true });
    await renderCompView(AutoCompleteComp, { items: ITEMS_JSON, ignoreCase: false });
    await user.type(field(), "PAR");
    await waitFor(() => expect(listed()).toEqual([]));
    await user.clear(field());
    await user.type(field(), "Par");
    await waitFor(() => expect(listed()).toEqual(["Paris"]));
  });

  it("also searches the value when searchLabelOnly is off, with or without case", async () => {
    const user = setupUser({ fakeTimers: true });
    const rendered = await renderCompView(AutoCompleteComp, { items: ITEMS_JSON, searchLabelOnly: false });
    await user.type(field(), "2-POR");
    await waitFor(() => expect(listed()).toEqual(["Porto"]));
    rendered.unmount();
    document.body.innerHTML = "";
    const exact = await renderCompView(AutoCompleteComp, { items: ITEMS_JSON, searchLabelOnly: false, ignoreCase: false });
    await user.type(field(), "2-POR");
    await waitFor(() => expect(listed()).toEqual([]));
    await user.clear(field());
    await user.type(field(), "2-por");
    await waitFor(() => expect(listed()).toEqual(["Porto"]));
    exact.unmount();
  });

  it("lists every option, unfiltered, when filtering by input is off", async () => {
    const user = setupUser({ fakeTimers: true });
    await renderCompView(AutoCompleteComp, { items: ITEMS_JSON, filterOptionsByInput: false });
    await user.type(field(), "zzz");
    await waitFor(() => expect(listed()).toEqual(["Paris", "Porto", "Berlin"]));
  });

  it("typing stores the text, clears valueInItems and fires change; clearing resets the selected option", async () => {
    const fired = installEventRecorder();
    const user = setupUser({ fakeTimers: true });
    const rendered = await renderCompView(AutoCompleteComp, { items: ITEMS_JSON, onEvent: scriptedEvents("change", "focus", "blur") });
    await user.type(field(), "Pa");
    await waitFor(() => expect(exposed(rendered).value).toBe("Pa"));
    expect(exposed(rendered).valueInItems).toBe(false);
    await waitFor(() => expect(fired).toEqual(expect.arrayContaining(["focus", "change"])));
    await user.clear(field());
    await waitFor(() => expect(exposed(rendered).value).toBe(""));
    expect(exposed(rendered).selectedOption).toEqual({});
    act(() => field().blur());
    await waitFor(() => expect(fired).toContain("blur"));
  });

  it.each([
    { valueOrLabel: "label", expected: "Paris" },
    { valueOrLabel: "value", expected: "1-paris" },
  ])("choosing an option takes its $valueOrLabel as the value, sets selectedOption and valueInItems and fires submit", async ({ valueOrLabel, expected }) => {
    const fired = installEventRecorder();
    const user = setupUser({ fakeTimers: true });
    const rendered = await renderCompView(AutoCompleteComp, { items: ITEMS_JSON, valueOrLabel, onEvent: scriptedEvents("submit") });
    await user.type(field(), "Pa");
    await waitFor(() => expect(listed()).toEqual(["Paris"]));
    // a person picks after a pause: the field ignores outside values for 100 ms after its last typed change (isTypingRef)
    act(() => {
      jest.advanceTimersByTime(PICK_PAUSE_MS);
    });
    pick("Paris");
    await waitFor(() => expect(exposed(rendered).value).toBe(expected));
    expect(exposed(rendered).valueInItems).toBe(true);
    expect(exposed(rendered).selectedOption).toMatchObject(ITEMS[0]);
    await waitFor(() => expect(fired).toContain("submit"));
    expect(field()).toHaveValue(expected);
  });

  it("shows the minimum length message once focused and typed, and keeps the field invalid", async () => {
    const user = setupUser({ fakeTimers: true });
    const rendered = await renderCompView(AutoCompleteComp, { label: { text: LABEL }, items: ITEMS_JSON, minLength: MIN_LENGTH });
    await user.type(field(), "ab");
    expect(await screen.findByText(trans("validationDesc.minLength", { length: 2, minLength: MIN_LENGTH }))).toBeInTheDocument();
    await waitFor(() => expect(exposed(rendered).invalid).toBe(true));
  });

  it("shows a value set from outside while the field is untouched", async () => {
    const rendered = await renderCompView(AutoCompleteComp, { items: ITEMS_JSON });
    callMethod(rendered.dispatch, "setValue", "Berlin");
    await waitFor(() => expect(field()).toHaveValue("Berlin"));
  });

  it("is disabled when configured and renders the tab index", async () => {
    await renderCompView(AutoCompleteComp, { disabled: "true", tabIndex: 3, items: ITEMS_JSON });
    expect(field()).toBeDisabled();
    expect(field()).toHaveAttribute("tabindex", "3");
  });

  it("focus and blur methods act on the rendered input", async () => {
    const rendered = await renderCompView(AutoCompleteComp, { items: ITEMS_JSON });
    callMethod(rendered.dispatch, "focus");
    await waitFor(() => expect(field()).toHaveFocus());
    callMethod(rendered.dispatch, "blur");
    await waitFor(() => expect(field()).not.toHaveFocus());
  });
});

describe("AutoCompleteComp property view", () => {
  it("shows every section, and the prefix and suffix icon options for the normal type", async () => {
    await renderPropertyView(AutoCompleteComp, { autoCompleteType: "normal" });
    [sectionNames.basic, sectionNames.interaction, sectionNames.validation, sectionNames.style, sectionNames.labelStyle, sectionNames.childrenInputFieldStyle].forEach((name) =>
      expect(screen.getAllByText(name).length).toBeGreaterThan(0)
    );
    expect(screen.getAllByText(trans("button.prefixIcon")).length).toBeGreaterThan(0);
    expect(screen.getAllByText(trans("autoComplete.searchLabelOnly")).length).toBeGreaterThan(0);
    expect(screen.getAllByText(trans("autoComplete.ignoreCase")).length).toBeGreaterThan(0);
  });

  it("hides the icon options for the AntDesign type", async () => {
    await renderPropertyView(AutoCompleteComp, { autoCompleteType: "AntDesign" });
    expect(screen.queryByText(trans("button.prefixIcon"))).toBeNull();
  });

  it("hides the search options when filtering by input is off", async () => {
    await renderPropertyView(AutoCompleteComp, { filterOptionsByInput: false });
    expect(screen.queryByText(trans("autoComplete.searchLabelOnly"))).toBeNull();
    expect(screen.queryByText(trans("autoComplete.ignoreCase"))).toBeNull();
  });
});

describe("AutoCompleteComp default value", () => {
  // COV-DEF-036: the autocomplete's default value never reaches its value (plans/coverage-defects.md)
  it("starts with the empty value while no default is configured", async () => {
    const mounted = await mountLinked(AutoCompleteComp, {});
    expect(mounted.comp().exposingValues.value).toBe("");
  });

  describe("with a default value of Paris", () => {
    let mounted: Awaited<ReturnType<typeof mountLinked>>;
    let rendered: Awaited<ReturnType<typeof renderCompView>>;

    beforeEach(async () => {
      mounted = await mountLinked(AutoCompleteComp, { defaultValue: "Paris", items: ITEMS_JSON });
      rendered = await renderCompView(AutoCompleteComp, { defaultValue: "Paris", items: ITEMS_JSON });
    });

    it("keeps the configured default value in the comp", () => {
      expect((mounted.comp() as any).children.defaultValue.getView().value).toBe("Paris");
    });

    it.failing("COV-DEF-036 exposes the default value as the value", () => {
      expect((mounted.comp() as any).exposingValues.value).toBe("Paris");
    });

    it.failing("COV-DEF-036 shows the default value in the field", () => {
      expect(field()).toHaveValue("Paris");
      expect(exposed(rendered).value).toBe("Paris");
    });
  });
});
