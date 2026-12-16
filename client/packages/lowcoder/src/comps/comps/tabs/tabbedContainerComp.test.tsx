import { fireEvent, screen, waitFor } from "@testing-library/react";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  appDsl,
  gridItem,
  renderApp,
  simpleContainerData,
} from "comps/comps/containerComp/containerFixtures.test.helpers";
import { TabbedContainerComp } from "./tabbedContainerComp";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { warning: jest.fn(), error: jest.fn(), success: jest.fn(), info: jest.fn(), open: jest.fn(), destroy: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const TABS_ID = "tab1";
const TABS_NAME = "tabs1";
const CHANGE_MESSAGE = "tab changed";

function tabsValue(overrides: Record<string, unknown> = {}) {
  return {
    tabs: {
      manual: [
        { id: 0, key: "one", label: "First tab" },
        { id: 1, key: "two", label: "Second tab" },
        { id: 2, key: "three", label: "Hidden tab", hidden: "true" },
      ],
    },
    containers: {
      0: simpleContainerData([{ id: "a", name: "textOne", text: "CONTENT-ONE" }]),
      1: simpleContainerData([{ id: "b", name: "textTwo", text: "CONTENT-TWO" }]),
      2: simpleContainerData([{ id: "c", name: "textThree", text: "CONTENT-THREE" }]),
    },
    onEvent: [{ name: "change", handler: { compType: "message", comp: { text: CHANGE_MESSAGE, level: "info" } } }],
    ...overrides,
  };
}

function tabsDsl(overrides: Record<string, unknown> = {}) {
  return appDsl([gridItem(TABS_ID, "tabbedContainer", TABS_NAME, tabsValue(overrides))]);
}

async function mounted(overrides: Record<string, unknown> = {}) {
  const rendered = await renderApp(tabsDsl(overrides));
  await screen.findByRole("tab", { name: "First tab" });
  const selectedKey = () =>
    (rendered.app.root().children.ui.getAllCompItems()[TABS_ID].children.comp as any).children.selectedTabKey.getView().value;
  return { ...rendered, selectedKey };
}

describe("tabbed container view", () => {
  it("shows the visible tabs and not the hidden one", async () => {
    await mounted();
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["First tab", "Second tab"]);
  });

  it("selects the first visible tab when the selected key is not a tab, and records that key", async () => {
    const { selectedKey } = await mounted({ selectedTabKey: "unknown" });
    expect(screen.getByRole("tab", { name: "First tab" }).getAttribute("aria-selected")).toBe("true");
    await waitFor(() => expect(selectedKey()).toBe("one"));
  });

  it("selects the first visible tab when the selected key belongs to a hidden tab", async () => {
    const { selectedKey } = await mounted({ selectedTabKey: "three" });
    expect(screen.getByRole("tab", { name: "First tab" }).getAttribute("aria-selected")).toBe("true");
    await waitFor(() => expect(selectedKey()).toBe("one"));
  });

  it("shows the content of the selected tab only (lazy behaviour)", async () => {
    await mounted();
    expect(await screen.findByText("CONTENT-ONE")).toBeTruthy();
    expect(screen.queryByText("CONTENT-TWO")).toBeNull();
  });

  it("clicking another tab shows its content, updates the selected key and fires the change event", async () => {
    const user = setupUser();
    const { selectedKey } = await mounted();
    await user.click(screen.getByRole("tab", { name: "Second tab" }));
    expect(await screen.findByText("CONTENT-TWO")).toBeTruthy();
    expect(selectedKey()).toBe("two");
    await waitFor(() => expect(messageInstance.info).toHaveBeenCalledTimes(1));
    expect((messageInstance.info as jest.Mock).mock.calls[0][0]).toBe(CHANGE_MESSAGE);
  });

  it("clicking the tab that is already selected fires nothing", async () => {
    const user = setupUser();
    await mounted();
    await user.click(screen.getByRole("tab", { name: "First tab" }));
    expect(messageInstance.info).not.toHaveBeenCalled();
  });

  it("keep-alive renders the content of every visible tab at once", async () => {
    await mounted({ tabBehavior: "keep-alive" });
    expect(await screen.findByText("CONTENT-ONE")).toBeTruthy();
    expect(screen.getByText("CONTENT-TWO")).toBeTruthy();
    expect(screen.queryByText("CONTENT-THREE")).toBeNull();
  });

  it("destroy removes the content of the tab that was left", async () => {
    const user = setupUser();
    await mounted({ tabBehavior: "destroy" });
    await screen.findByText("CONTENT-ONE");
    await user.click(screen.getByRole("tab", { name: "Second tab" }));
    await screen.findByText("CONTENT-TWO");
    await waitFor(() => expect(screen.queryByText("CONTENT-ONE")).toBeNull());
  });

  it("lazy keeps the content of the tab that was left, hidden", async () => {
    const user = setupUser();
    await mounted();
    await screen.findByText("CONTENT-ONE");
    await user.click(screen.getByRole("tab", { name: "Second tab" }));
    await screen.findByText("CONTENT-TWO");
    expect(screen.getByText("CONTENT-ONE")).toBeTruthy();
  });

  it("puts the icon of a tab on the configured side of its label", async () => {
    await mounted({
      tabs: {
        manual: [
          { id: 0, key: "one", label: "First tab", icon: "/icon:antd/homeoutlined", iconPosition: "left" },
          { id: 1, key: "two", label: "Second tab", icon: "/icon:antd/homeoutlined", iconPosition: "right" },
          { id: 2, key: "three", label: "No icon" },
        ],
      },
    });
    const spans = (name: string) => Array.from(screen.getByRole("tab", { name: new RegExp(name) }).querySelectorAll("span[style]"));
    expect(spans("First tab").map((span) => (span as HTMLElement).style.marginRight)).toEqual(["4px"]);
    expect(spans("Second tab").map((span) => (span as HTMLElement).style.marginLeft)).toEqual(["4px"]);
    expect(spans("No icon")).toEqual([]);
  });

  it("is read-only in a read-only app but still switches tabs", async () => {
    const user = setupUser();
    await renderApp(tabsDsl(), { readOnly: true });
    await user.click(await screen.findByRole("tab", { name: "Second tab" }));
    expect(await screen.findByText("CONTENT-TWO")).toBeTruthy();
  });
});

describe("tabbed container property view", () => {
  // a unique label of each group of controls: section titles such as "Style" also occur inside other controls
  const has = (text: string) => screen.queryAllByText(text).length > 0;
  const sections = () => ({
    basic: has(trans("tabbedContainer.tab")),
    interaction: has(trans("tabbedContainer.tabBehavior")),
    layout: has(trans("tabbedContainer.placement")),
    style: has("Body Style"),
    animation: has(sectionNames.animationStyle),
  });

  it.each([
    ["logic", { basic: true, interaction: true, layout: false, style: false, animation: false }],
    ["layout", { basic: true, interaction: false, layout: true, style: true, animation: true }],
    ["both", { basic: true, interaction: true, layout: true, style: true, animation: true }],
  ] as const)("in %s mode it shows the sections of that mode", async (editorModeStatus, expected) => {
    await renderPropertyView(TabbedContainerComp, tabsValue() as any, { editorModeStatus });
    console.log(`[tabs] mode ${editorModeStatus}: ${JSON.stringify(sections())}`);
    expect(sections()).toEqual(expected);
  });

  it("offers the tab behaviour and shows the header style only while the tab header is shown", async () => {
    await renderPropertyView(TabbedContainerComp, tabsValue() as any, { editorModeStatus: "both" });
    expect(screen.getAllByText(trans("tabbedContainer.tabBehavior")).length).toBeGreaterThan(0);
    expect(screen.getByText("Header Style")).toBeTruthy();
  });

  it("omits the header style when the tab header is hidden", async () => {
    await renderPropertyView(TabbedContainerComp, tabsValue({ showHeader: false }) as any, { editorModeStatus: "layout" });
    expect(screen.queryByText("Header Style")).toBeNull();
    expect(screen.getByText("Body Style")).toBeTruthy();
  });

  it("shows the vertical scrollbar option only while the height is fixed", async () => {
    const fixed = await renderPropertyView(TabbedContainerComp, tabsValue({ autoHeight: "fixed" }) as any, { editorModeStatus: "layout" });
    expect(screen.getAllByText(trans("prop.showVerticalScrollbar")).length).toBeGreaterThan(0);
    fixed.view.unmount();
    await renderPropertyView(TabbedContainerComp, tabsValue({ autoHeight: "auto" }) as any, { editorModeStatus: "layout" });
    expect(screen.queryByText(trans("prop.showVerticalScrollbar"))).toBeNull();
  });
});

describe("tabbed container exposing", () => {
  it("exposes the selected tab key under the documented name", async () => {
    const { app } = await mounted({ selectedTabKey: "two" });
    const comp = app.root().children.ui.getAllCompItems()[TABS_ID].children.comp as any;
    expect(comp.exposingValues.selectedTabKey).toBe("two");
  });
});
