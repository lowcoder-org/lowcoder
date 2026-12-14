// A JSON Schema Form is controlled by the app's data, which reaches the comp's view one debounced render after the
// typing. A submit inside that window must keep the validation errors RJSF has just set.
import "comps";
import { act, fireEvent, render } from "@testing-library/react";
import { useMemo } from "react";
import { ROOT_VIEW_UPDATE_MAX_WAIT } from "constants/perf";
import { useCompInstance } from "comps/utils/useCompInstance";
import { i18nObjs } from "i18n";
import { JsonSchemaFormComp } from "comps/comps/jsonSchemaFormComp/jsonSchemaFormComp";

/** Long enough for the root view's debounced render (at most ROOT_VIEW_UPDATE_MAX_WAIT) to have happened. */
const ROOT_RENDER_SETTLE_MS = ROOT_VIEW_UPDATE_MAX_WAIT * 3;
/** Inside the root view's debounce window: the typed data has not reached the comp's view yet. */
const INSIDE_DEBOUNCE_MS = 30;
const SHORT_PHONE = "123";
const VALID_PHONE = "12345678901";
const DEFAULT_DATA = i18nObjs.jsonForm.defaultFormData as Record<string, string>;
const RECORD_SUBMIT = "__jsonSchemaFormTestSubmit";
const KEYSTROKES = ["1", "12", "123"];

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  }),
});
/** The width the container reports, and the callbacks of the observers of its size: a test changes the one and fires the other. */
let containerOffsetWidth = 640;
const resizeCallbacks = new Set<() => void>();
Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
  configurable: true,
  get: () => containerOffsetWidth,
});
(window as any).ResizeObserver = class {
  private readonly callback: () => void;
  constructor(callback: () => void) {
    this.callback = callback;
  }
  observe() {
    resizeCallbacks.add(this.callback);
  }
  unobserve() {}
  disconnect() {
    resizeCallbacks.delete(this.callback);
  }
};
/** The container gets another width: the view of the comp renders again with the props of its last render. */
const resizeContainer = (width: number) =>
  act(() => {
    containerOffsetWidth = width;
    resizeCallbacks.forEach((callback) => callback());
  });

const sleep = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

/** Mounts the comp through the real instance hook; a real run-script handler records the data at each submit. */
function renderForm(extra: Record<string, unknown> = {}) {
  const submits: Array<Record<string, unknown>> = [];
  let container: any = null;
  (window as any)[RECORD_SUBMIT] = () => submits.push({ ...container.comp.children.data.getView().value });
  const initialValue = {
    data: JSON.stringify(DEFAULT_DATA),
    onEvent: [
      {
        name: "submit",
        handler: {
          compType: "runScript",
          comp: { script: `window.${RECORD_SUBMIT}()` },
          condition: "",
          slowdown: "debounce",
          delay: "",
        },
      },
    ],
    ...extra,
  };
  function Host() {
    const params = useMemo(() => ({ Comp: JsonSchemaFormComp, initialValue }), []);
    const [comp, compContainer] = useCompInstance(params as any);
    container = compContainer;
    return comp ? <>{(comp as any).getView()}</> : null;
  }
  const view = render(<Host />);
  const field = (name: string) => view.container.querySelector(`#root_${name}`) as HTMLInputElement;
  return {
    submits,
    field,
    hasError: (name: string) => !!field(name).closest(".field-string.has-error"),
    type: (name: string, value: string) => fireEvent.change(field(name), { target: { value } }),
    submit: () => fireEvent.click(view.container.querySelector("button[type=submit]")!),
    data: () => container.comp.children.data.getView().value,
    setDataFromApp: (value: object) =>
      act(() => {
        container.comp.children.data.getView().onChange(value);
      }),
    countCompChanges: () => {
      const counter = { changes: 0 };
      container.addChangeListener(() => counter.changes++);
      return counter;
    },
  };
}

beforeEach(() => {
  containerOffsetWidth = 640;
  jest.spyOn(console, "error").mockImplementation(() => {});
});

describe("jsonSchemaForm submit right after typing", () => {
  it.each([
    { gapMs: 0, label: "in the same moment" },
    { gapMs: INSIDE_DEBOUNCE_MS, label: "before the app re-renders" },
    { gapMs: ROOT_RENDER_SETTLE_MS, label: "after the app re-rendered (control)" },
  ])("a too short phone submitted $label keeps the field's error and does not run the handler", async ({ gapMs }) => {
    const form = renderForm();
    await sleep(ROOT_RENDER_SETTLE_MS);
    form.type("phone", SHORT_PHONE);
    if (gapMs) await sleep(gapMs);
    form.submit();
    const rightAfter = form.hasError("phone");
    await sleep(ROOT_RENDER_SETTLE_MS);
    const later = form.hasError("phone");
    console.log(`[jsonSchemaFormComp] gap=${gapMs}ms errorRightAfter=${rightAfter} errorAfterSettle=${later} submits=${form.submits.length}`);
    expect(rightAfter).toBe(true);
    expect(later).toBe(true);
    expect(form.submits).toHaveLength(0);
  });

  it("valid data submitted at once runs the handler once with the typed data", async () => {
    const form = renderForm();
    await sleep(ROOT_RENDER_SETTLE_MS);
    form.type("name", "e2e");
    form.submit();
    await sleep(ROOT_RENDER_SETTLE_MS);
    console.log(`[jsonSchemaFormComp] valid submit: handler data=${JSON.stringify(form.submits)} comp data=${JSON.stringify(form.data())}`);
    expect(form.submits).toEqual([{ ...DEFAULT_DATA, name: "e2e" }]);
    expect(form.data()).toEqual({ ...DEFAULT_DATA, name: "e2e" });
  });

  it("typing after a failed submit clears that field's error without validating again", async () => {
    const form = renderForm();
    await sleep(ROOT_RENDER_SETTLE_MS);
    form.type("phone", SHORT_PHONE);
    form.submit();
    await sleep(ROOT_RENDER_SETTLE_MS);
    const afterFailedSubmit = form.hasError("phone");
    form.type("phone", SHORT_PHONE + "4");
    await sleep(ROOT_RENDER_SETTLE_MS);
    const afterTyping = form.hasError("phone");
    console.log(`[jsonSchemaFormComp] error after failed submit=${afterFailedSubmit}, after typing a still short value=${afterTyping}`);
    expect(afterFailedSubmit).toBe(true);
    expect(afterTyping).toBe(false);
  });
});

describe("jsonSchemaForm render of the comp without new data", () => {
  it("a container width change before the app re-renders keeps the error and the typed value", async () => {
    const form = renderForm();
    await sleep(ROOT_RENDER_SETTLE_MS);
    form.type("phone", SHORT_PHONE);
    form.submit();
    const beforeResize = form.hasError("phone");
    await resizeContainer(containerOffsetWidth + 100);
    const afterResize = form.hasError("phone");
    const typedValue = form.field("phone").value;
    await sleep(ROOT_RENDER_SETTLE_MS);
    const settled = [form.hasError("phone"), form.field("phone").value];
    console.log(`[jsonSchemaFormComp] resize inside the window: errorBefore=${beforeResize} errorAfter=${afterResize} value=${typedValue} settled=${JSON.stringify(settled)}`);
    expect(beforeResize).toBe(true);
    expect(afterResize).toBe(true);
    expect(typedValue).toBe(SHORT_PHONE);
    expect(settled).toEqual([true, SHORT_PHONE]);
  });

  it("a container width change after the app re-rendered (control) keeps the error and the typed value", async () => {
    const form = renderForm();
    await sleep(ROOT_RENDER_SETTLE_MS);
    form.type("phone", SHORT_PHONE);
    form.submit();
    await sleep(ROOT_RENDER_SETTLE_MS);
    await resizeContainer(containerOffsetWidth + 100);
    const observed = [form.hasError("phone"), form.field("phone").value];
    console.log(`[jsonSchemaFormComp] resize after the app re-rendered: error=${observed[0]} value=${observed[1]}`);
    expect(observed).toEqual([true, SHORT_PHONE]);
  });
});

describe("jsonSchemaForm data set by the app", () => {
  it.each([
    { waitAfterTypingMs: ROOT_RENDER_SETTLE_MS, label: "after the typed data arrived" },
    { waitAfterTypingMs: 0, label: "before the typed data arrived" },
  ])("is shown when it changes $label", async ({ waitAfterTypingMs }) => {
    const form = renderForm();
    await sleep(ROOT_RENDER_SETTLE_MS);
    form.type("phone", SHORT_PHONE);
    if (waitAfterTypingMs) await sleep(waitAfterTypingMs);
    await form.setDataFromApp({ name: "Ext", phone: VALID_PHONE, birthday: "" });
    await sleep(ROOT_RENDER_SETTLE_MS);
    const shown = [form.field("name").value, form.field("phone").value];
    console.log(`[jsonSchemaFormComp] inputs after the app set the data ${JSON.stringify(shown)}`);
    expect(shown).toEqual(["Ext", VALID_PHONE]);
  });

  it("reset after submit shows the default data again", async () => {
    const form = renderForm({ resetAfterSubmit: true });
    await sleep(ROOT_RENDER_SETTLE_MS);
    form.type("name", "e2e");
    form.type("phone", VALID_PHONE);
    form.submit();
    await sleep(ROOT_RENDER_SETTLE_MS);
    const shown = [form.field("name").value, form.field("phone").value];
    console.log(`[jsonSchemaFormComp] after reset: submits=${form.submits.length} data=${JSON.stringify(form.data())} inputs=${JSON.stringify(shown)}`);
    expect(form.submits).toHaveLength(1);
    expect(form.data()).toEqual(DEFAULT_DATA);
    expect(shown).toEqual([DEFAULT_DATA.name, DEFAULT_DATA.phone]);
  });

  it("reset after submit shows the previous data again when the schema has no properties", async () => {
    const OPEN_SCHEMA = { type: "object", additionalProperties: { type: "string" } };
    const START = { note: "abc" };
    const form = renderForm({ schema: JSON.stringify(OPEN_SCHEMA), data: JSON.stringify(START), resetAfterSubmit: true });
    await sleep(ROOT_RENDER_SETTLE_MS);
    form.type("note", "typed");
    form.submit();
    await sleep(ROOT_RENDER_SETTLE_MS);
    console.log(`[jsonSchemaFormComp] schema without properties after reset: submits=${form.submits.length} data=${JSON.stringify(form.data())} input=${form.field("note")?.value}`);
    expect(form.submits).toHaveLength(1);
    expect(form.data()).toEqual(START);
    expect(form.field("note").value).toBe(START.note);
  });

  it("each keystroke is one change of the comp, and the last one is kept", async () => {
    const form = renderForm();
    await sleep(ROOT_RENDER_SETTLE_MS);
    const counter = form.countCompChanges();
    for (const value of KEYSTROKES) form.type("phone", value);
    await sleep(ROOT_RENDER_SETTLE_MS);
    console.log(`[jsonSchemaFormComp] ${KEYSTROKES.length} keystrokes: comp changes=${counter.changes} input=${form.field("phone").value} data=${form.data().phone}`);
    expect(counter.changes).toBe(KEYSTROKES.length);
    expect([form.field("phone").value, form.data().phone]).toEqual([SHORT_PHONE, SHORT_PHONE]);
  });
});
