import { render, screen, waitFor, within, act, cleanup } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { ControlButton } from "comps/comps/meetingComp/controlButton";
import { mountAppRoot, mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { stubElementSizes } from "test/browser.test.helpers";
import { restoreProperty } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";
import { JSONObject } from "util/jsonTypes";

jest.mock("copy-to-clipboard");

const DOUBLE_CLICK_WINDOW_MS = 300;
const ICON = "/icon:solid/AngleUp";
const ASSET_URL = "https://assets.example/mic.png";
const FORM_NAME = "form1";

describe("meeting ControlButton view", () => {
  it("draws the standard icon inside the button and fires click after the double-click window", async () => {
    jest.useFakeTimers();
    try {
      const user = setupUser({ fakeTimers: true });
      await renderCompView(ControlButton, { prefixIcon: ICON, onEvent: recordedEvents("click") });
      const button = screen.getByRole("button");
      expect(button.querySelector("svg, span[role='img'], img")).not.toBeNull();

      await user.click(button);
      expect(firedEvents()).toEqual([]);
      act(() => {
        jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
      });

      expect(firedEvents()).toEqual(["click"]);
    } finally {
      jest.useRealTimers();
    }
  });

  it("draws an <img> for an asset-library icon and nothing for an asset without a value", async () => {
    await renderCompView(ControlButton, { sourceMode: "asset-library", iconScoutAsset: { uuid: "a", value: ASSET_URL, preview: "" } });
    expect(screen.getByRole("button").querySelector("img")).toHaveAttribute("src", ASSET_URL);
    cleanup();

    await renderCompView(ControlButton, { sourceMode: "asset-library", iconScoutAsset: { uuid: "", value: "", preview: "" } });
    expect(screen.getByRole("button").querySelector("img")).toBeNull();
  });

  it("does not draw the standard icon in asset-library mode", async () => {
    await renderCompView(ControlButton, { sourceMode: "asset-library", prefixIcon: ICON });
    expect(screen.getByRole("button").querySelector("svg, span[role='img']")).toBeNull();
  });

  it("is disabled when told so, and shows the loading state", async () => {
    await renderCompView(ControlButton, { disabled: "true", loading: "true" });
    const button = screen.getByRole("button");
    expect(button).toBeDisabled();
    expect(button).toHaveClass("ant-btn-loading");
  });

  it("keeps the configured radius on the button", async () => {
    await renderCompView(ControlButton, { style: { radius: "11px" } });
    expect(screen.getByRole("button")).toHaveStyle({ borderRadius: "11px" });
  });

  it("reads the old style names (backgroundColor, borderColor, color) as background, border and text", async () => {
    await renderCompView(ControlButton, { style: { backgroundColor: "#112233", borderColor: "#445566", color: "#778899" } });
    expect(screen.getByRole("button")).toHaveStyle({ borderColor: "#445566" });
  });

  it("fills its wrapper when the height is automatic", async () => {
    await renderCompView(ControlButton, { autoHeight: "auto" });
    expect(screen.getByRole("button")).toHaveStyle({ width: "100%", height: "100%" });
  });

  describe("fixed height follows the container size", () => {
    const CONTAINER_WIDTH = 140;
    const CONTAINER_HEIGHT = 90;
    beforeEach(() => {
      // jsdom measures nothing: element sizes come from the shared stub, the height from this local one
      stubElementSizes(CONTAINER_WIDTH);
      restoreProperty(Element.prototype, "clientHeight", Object.getOwnPropertyDescriptor(Element.prototype, "clientHeight"));
      Object.defineProperty(Element.prototype, "clientHeight", { configurable: true, get: () => CONTAINER_HEIGHT });
    });

    it("sizes the button to the container's pixels once the container is measured", async () => {
      await renderCompView(ControlButton, { autoHeight: "fixed" });

      await waitFor(() =>
        expect(screen.getByRole("button")).toHaveStyle({ width: `${CONTAINER_WIDTH}px`, height: `${CONTAINER_HEIGHT}px` })
      );
    });

    it("does not touch the pixel size when the height is automatic", async () => {
      await renderCompView(ControlButton, { autoHeight: "auto" });
      expect(screen.getByRole("button").style.width).toBe("100%");
    });
  });
});

describe("meeting ControlButton submit type bound to a form", () => {
  const appDsl = (formComp: JSONObject) => ({
    ui: {
      items: {
        f1: { compType: "form", name: FORM_NAME, comp: formComp },
        b1: { compType: "controlButton", name: "ctl1", comp: { type: "submit", form: FORM_NAME, prefixIcon: ICON } },
      },
      layout: {
        f1: { i: "f1", x: 0, y: 0, w: 12, h: 20 },
        b1: { i: "b1", x: 0, y: 20, w: 6, h: 5 },
      },
    },
    hooks: [],
  });

  it("submits the form on click", async () => {
    const user = setupUser();
    const app = await mountAppRoot(appDsl({ onEvent: recordedEvents("submit") }));
    app.render({ views: (root) => root.children.ui.getAllCompItems()["b1"].getView() });

    await user.click(screen.getByRole("button"));

    await waitFor(() => expect(firedEvents()).toEqual(["submit"]));
  });

  it("is disabled while the form cannot be submitted", async () => {
    const app = await mountAppRoot(appDsl({ disabled: "true" }));
    app.render({ views: (root) => root.children.ui.getAllCompItems()["b1"].getView() });

    expect(screen.getByRole("button")).toBeDisabled();
  });

  it("does nothing on click when the chosen form does not exist", async () => {
    const user = setupUser();
    const app = await mountAppRoot({
      ...appDsl({}),
      ui: {
        items: { b1: { compType: "controlButton", name: "ctl1", comp: { type: "submit", form: "ghost" } } },
        layout: { b1: { i: "b1", x: 0, y: 0, w: 6, h: 5 } },
      },
    });
    app.render({ views: (root) => root.children.ui.getAllCompItems()["b1"].getView() });

    await user.click(screen.getByRole("button"));

    expect(firedEvents()).toEqual([]);
    expect(screen.getByRole("button")).toBeEnabled();
  });

  it("lists the forms and the chosen form's submit event in the property view", async () => {
    const app = await mountAppRoot(appDsl({ onEvent: recordedEvents("submit") }));
    app.store.getState().setEditorModeStatus("logic");
    const control = app.root().children.ui.getAllCompItems()["b1"].children.comp as any;
    render(app.wrap(() => <>{control.children.form.getPropertyView()}</>));

    expect(screen.getByText(trans("button.formToSubmit"))).toBeInTheDocument();
    expect(screen.getByText(trans("button.formButtonEvent"))).toBeInTheDocument();
    expect(screen.getAllByText(FORM_NAME)).toHaveLength(2);
  });

  it("selects the form when its name is clicked in the property view", async () => {
    const user = setupUser();
    const app = await mountAppRoot(appDsl({ onEvent: recordedEvents("submit") }));
    app.store.getState().setEditorModeStatus("logic");
    const control = app.root().children.ui.getAllCompItems()["b1"].children.comp as any;
    render(app.wrap(() => <>{control.children.form.getPropertyView()}</>));

    await user.click(within(screen.getByText(trans("button.formButtonEvent"))).getByText(FORM_NAME));

    expect(Array.from(app.editorState().selectedCompNames)).toEqual([FORM_NAME]);
  });
});

describe("meeting ControlButton model and property view", () => {
  it("exposes loading and follows its height mode in autoHeight()", async () => {
    const fixed = await mountComp(ControlButton, { autoHeight: "fixed" });
    expect(fixed.comp().exposingValues.loading).toBe(false);
    expect(fixed.comp().autoHeight()).toBe(false);
    const auto = await mountComp(ControlButton, { autoHeight: "auto" });
    expect(auto.comp().autoHeight()).toBe(true);
  });

  it("accepts an old boolean autoHeight value", async () => {
    const mounted = await mountComp(ControlButton, { autoHeight: true });
    expect(mounted.comp().autoHeight()).toBe(true);
  });

  it("offers the icon picker of the chosen source mode", async () => {
    const standard = await renderPropertyView(ControlButton, { sourceMode: "standard" });
    expect(screen.getAllByText(trans("button.icon")).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Premium Media Pack has been retired/)).toBeNull();
    standard.view.unmount();

    await renderPropertyView(ControlButton, { sourceMode: "asset-library" });
    expect(screen.getByText(/Premium Media Pack has been retired/)).toBeInTheDocument();
  });

  it.each([
    { mode: "logic" as const, shown: sectionNames.interaction, hidden: sectionNames.layout },
    { mode: "layout" as const, shown: sectionNames.layout, hidden: sectionNames.interaction },
  ])("shows only $shown in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(ControlButton, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(shown).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).toBeNull();
  });
});
