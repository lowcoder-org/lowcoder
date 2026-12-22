import copy from "copy-to-clipboard";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { ButtonComp } from "comps/comps/buttonComp/buttonComp";
import { renderCompView, renderPropertyView, mountComp, mountAppRoot } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";
import { JSONObject } from "util/jsonTypes";

jest.mock("copy-to-clipboard");

const DOUBLE_CLICK_WINDOW_MS = 300;
const TEXT = "Press me";

describe("ButtonComp view", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("shows the configured text and fires the click event once the double-click window has passed", async () => {
    const user = setupUser({ fakeTimers: true });
    await renderCompView(ButtonComp, { text: TEXT, onEvent: recordedEvents("click", "doubleClick") });

    await user.click(screen.getByRole("button", { name: TEXT }));
    expect(firedEvents()).toEqual([]);
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
    });
    expect(firedEvents()).toEqual(["click"]);
  });

  it("fires doubleClick (and no click) for two clicks inside the window", async () => {
    const user = setupUser({ fakeTimers: true });
    await renderCompView(ButtonComp, { text: TEXT, onEvent: recordedEvents("click", "doubleClick") });
    const button = screen.getByRole("button", { name: TEXT });

    await user.click(button);
    await user.click(button);
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS * 2);
    });
    expect(firedEvents()).toEqual(["doubleClick"]);
  });

  it("does not fire an event when the button is disabled", async () => {
    await renderCompView(ButtonComp, { text: TEXT, disabled: "true", onEvent: recordedEvents("click") });

    const button = screen.getByRole("button", { name: TEXT });
    expect(button).toBeDisabled();
    // user-event refuses to click an element with `pointer-events: none` (the wrapper sets it on a disabled button)
    fireEvent.click(button);
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
    });
    expect(copy).not.toHaveBeenCalled();
  });

  it("does not run the click handler after the view has unmounted", async () => {
    const user = setupUser({ fakeTimers: true });
    const rendered = await renderCompView(ButtonComp, { text: TEXT, onEvent: recordedEvents("click") });
    await user.click(screen.getByRole("button", { name: TEXT }));
    rendered.unmount();
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
    });
    expect(copy).not.toHaveBeenCalled();
  });

  it("draws no label text when the text is empty", async () => {
    await renderCompView(ButtonComp, { text: "" });
    expect(screen.getByRole("button").textContent).toBe("");
  });

  it("renders the loading state and the tabIndex given", async () => {
    await renderCompView(ButtonComp, { text: TEXT, loading: "true", tabIndex: 3 });
    const button = screen.getByRole("button");
    expect(button).toHaveClass("ant-btn-loading");
    expect(button).toHaveAttribute("tabindex", "3");
  });

  it("applies the style control to the button", async () => {
    await renderCompView(ButtonComp, { text: TEXT, style: { text: "#112233", radius: "7px" } });
    expect(screen.getByRole("button")).toHaveStyle({ color: "#112233", borderRadius: "7px" });
  });
});

describe("ButtonComp model", () => {
  it("exposes its text and loading state", async () => {
    const mounted = await mountComp(ButtonComp, { text: "label" });
    const exposed = mounted.comp().exposingValues;
    expect(exposed.text).toBe("label");
    expect(exposed.loading).toBe(false);
  });
});

describe("ButtonComp property view", () => {
  it.each([
    { mode: "logic" as const, present: [sectionNames.basic, sectionNames.interaction], absent: [sectionNames.style, sectionNames.layout] },
    { mode: "layout" as const, present: [sectionNames.basic, sectionNames.layout, sectionNames.style], absent: [sectionNames.interaction] },
    { mode: "both" as const, present: [sectionNames.basic, sectionNames.interaction, sectionNames.layout, sectionNames.style], absent: [] },
  ])("shows the sections of the $mode editor mode", async ({ mode, present, absent }) => {
    await renderPropertyView(ButtonComp, { text: TEXT }, { editorModeStatus: mode });
    present.forEach((name) => expect(screen.getAllByText(name).length).toBeGreaterThan(0));
    absent.forEach((name) => expect(screen.queryByText(name)).toBeNull());
  });

  it("offers the form selector instead of the click event for a submit button", async () => {
    await renderPropertyView(ButtonComp, { text: TEXT, type: "submit" }, { editorModeStatus: "logic" });
    expect(screen.getByText(trans("button.formToSubmit"))).toBeInTheDocument();
    expect(screen.queryByText(trans("prop.tabIndex"))).toBeInTheDocument();
    expect(screen.queryByText(trans("eventHandler.eventHandlers"))).toBeNull();
  });

  it("offers the click event handlers for a normal button", async () => {
    await renderPropertyView(ButtonComp, { text: TEXT }, { editorModeStatus: "logic" });
    expect(screen.getAllByText(trans("eventHandler.eventHandlers")).length).toBeGreaterThan(0);
  });
});

describe("ButtonComp submit button bound to a form", () => {
  const FORM_NAME = "form1";
  const BUTTON_NAME = "button1";
  const appDsl = (formComp: JSONObject, buttonComp: JSONObject = {}) => ({
    ui: {
      items: {
        f1: { compType: "form", name: FORM_NAME, comp: formComp },
        b1: { compType: "button", name: BUTTON_NAME, comp: { text: TEXT, type: "submit", form: FORM_NAME, ...buttonComp } },
      },
      layout: {
        f1: { i: "f1", x: 0, y: 0, w: 12, h: 20 },
        b1: { i: "b1", x: 0, y: 20, w: 6, h: 5 },
      },
    },
    hooks: [],
  });
  const buttonOf = (app: Awaited<ReturnType<typeof mountAppRoot>>) =>
    app.root().children.ui.getAllCompItems()["b1"].children.comp as any;

  it("submits the chosen form on click and fires the form's submit event", async () => {
    const user = setupUser();
    const app = await mountAppRoot(appDsl({ onEvent: recordedEvents("submit") }));
    app.render({ views: (root) => root.children.ui.getAllCompItems()["b1"].getView() });

    await user.click(screen.getByRole("button", { name: TEXT }));

    await waitFor(() => expect(firedEvents()).toEqual(["submit"]));
  });

  it("is disabled while the form refuses to submit", async () => {
    const app = await mountAppRoot(appDsl({ disabled: "true", onEvent: recordedEvents("submit") }));
    app.render({ views: (root) => root.children.ui.getAllCompItems()["b1"].getView() });

    expect(screen.getByRole("button", { name: TEXT })).toBeDisabled();
  });

  it("lists the forms of the app in the property view and shows the submit event of the chosen one", async () => {
    const app = await mountAppRoot(appDsl({ onEvent: recordedEvents("submit") }));
    app.store.getState().setEditorModeStatus("logic");
    render(app.wrap(() => <>{buttonOf(app).getPropertyView()}</>));

    expect(screen.getByText(trans("button.formToSubmit"))).toBeInTheDocument();
    // the chosen form's own event section is embedded, headed by the form's name
    // once as the dropdown's selected value, once as the label of the embedded event section
    expect(screen.getAllByText(FORM_NAME)).toHaveLength(2);
    expect(screen.getByText(trans("button.formButtonEvent"))).toBeInTheDocument();
  });

  it("selects the form in the right panel when its name is clicked in the property view", async () => {
    const user = setupUser();
    const app = await mountAppRoot(appDsl({ onEvent: recordedEvents("submit") }));
    app.store.getState().setEditorModeStatus("logic");
    render(app.wrap(() => <>{buttonOf(app).getPropertyView()}</>));

    // the text "formButtonEvent" sits next to the clickable form name inside one title element
    const label = within(screen.getByText(trans("button.formButtonEvent"))).getByText(FORM_NAME);
    await user.click(label);

    expect(Array.from(app.editorState().selectedCompNames)).toEqual([FORM_NAME]);
  });

  it("shows no event section when the chosen form does not exist", async () => {
    const app = await mountAppRoot(appDsl({}, { form: "missing" }));
    app.store.getState().setEditorModeStatus("logic");
    render(app.wrap(() => <>{buttonOf(app).getPropertyView()}</>));

    expect(screen.getByText(trans("button.formToSubmit"))).toBeInTheDocument();
    expect(screen.queryByText(trans("button.formButtonEvent"))).toBeNull();
  });
});
