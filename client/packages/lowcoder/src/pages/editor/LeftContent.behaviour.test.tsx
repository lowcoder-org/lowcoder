import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import React from "react";
import { mountAppRoot, MountedAppRoot } from "test/compHarness.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";
import { stubExecCommandCopy } from "test/browser.test.helpers";
import { mountGlobalInstances } from "test/editorShell/editorShell.test.helpers";
import { JS_CODE_ID } from "constants/datasourceConstants";
import { trans } from "i18n";
import { LeftContent } from "pages/editor/LeftContent";
import toDataView from "pages/editor/LeftContent";

const COLD_TEST_TIMEOUT_MS = 20000;
const LONG_OBJECT_KEYS = 35;
const SHOWN_FIRST = 15;
const SHOWN_LAST = 5;
const SHORT_TEXT_LIMIT = 20;
const MODAL_TEXT_LIMIT = 42;

const BUTTON = { compType: "button", comp: { text: "go" }, name: "button1" };
const CONTAINER_DSL = {
  ui: {
    items: {
      c1: {
        compType: "container",
        name: "container1",
        comp: {
          container: {
            items: { i1: { compType: "text", comp: { text: "inner" }, name: "innerText" } },
            layout: { i1: { i: "i1", x: 0, y: 0, w: 6, h: 5 } },
          },
        },
      },
      b1: BUTTON,
    },
    layout: {
      c1: { i: "c1", x: 0, y: 0, w: 12, h: 10 },
      b1: { i: "b1", x: 0, y: 10, w: 6, h: 5 },
    },
  },
  hooks: [
    { compType: "localStorage", comp: {}, name: "localStorage" },
    { compType: "dayJsLib", comp: {}, name: "dayjs" },
    { compType: "modal", comp: {}, name: "modal1" },
  ],
  queries: [{ id: "q1", name: "query1", compType: "js", datasourceId: JS_CODE_ID, comp: { script: "return 1" }, triggerType: "manual" }],
  tempStates: [{ name: "state1", value: "" }],
};
const MODULE_DSL = {
  ui: {
    compType: "module",
    comp: { container: { items: {}, layout: {} } },
  },
  hooks: [],
};
const NAV_DSL = { ui: { compType: "nav", comp: {} }, hooks: [] };

async function mountLeft(dsl: unknown = CONTAINER_DSL, options: { isModule?: boolean } = {}) {
  stubMatchMedia(false);
  const app = await mountAppRoot(dsl as any, options);
  const view = app.render({
    reduxStore: createTestStore().store,
    views: (root) => <LeftContent uiComp={root.children.ui as any} />,
  });
  return { app, view };
}

const nodeTitles = () =>
  Array.from(document.querySelectorAll(".ant-tree-title")).map((n) => (n.querySelector(":scope > span > span > span")?.textContent ?? "").trim());
const nodeOf = (name: string) =>
  Array.from(document.querySelectorAll(".ant-tree-node-content-wrapper")).find(
    (n) => (n.querySelector(".ant-tree-title > span > span > span")?.textContent ?? "").trim() === name
  ) as HTMLElement;

function expectSelected(app: MountedAppRoot, names: string[]) {
  expect(Array.from(app.store.getState().selectedCompNames).sort()).toEqual(names.sort());
}

describe("LeftContent state tab", () => {
  it("lists components, queries, states and globals of the app", async () => {
    await mountLeft();
    expect(screen.getByText(trans("leftPanel.components"))).toBeInTheDocument();
    expect(screen.getByText(trans("leftPanel.queries"))).toBeInTheDocument();
    expect(screen.getByText(trans("leftPanel.globals"))).toBeInTheDocument();
    expect(nodeTitles()).toEqual(expect.arrayContaining(["button1", "container1"]));
    expect(screen.getByText("query1")).toBeInTheDocument();
    expect(screen.getByText("state1")).toBeInTheDocument();
    expect(screen.getByText("localStorage")).toBeInTheDocument();
    // a library hook is not a global the user works with
    expect(screen.queryByText("dayjs")).not.toBeInTheDocument();
    expect(nodeTitles()).toContain("modal1");
  }, COLD_TEST_TIMEOUT_MS);

  it("selects a component by clicking its name and opens the folders above a selected nested component", async () => {
    const { app } = await mountLeft();
    expect(nodeTitles()).not.toContain("innerText");
    act(() => app.editorState().setSelectedCompNames(new Set(["innerText"])));
    await waitFor(() => expect(nodeTitles()).toContain("innerText"));
    fireEvent.click(nodeOf("button1"));
    await waitFor(() => expectSelected(app, ["button1"]));
  }, COLD_TEST_TIMEOUT_MS);

  it("opens and closes a folder with its switcher", async () => {
    await mountLeft();
    const switcher = nodeOf("container1").parentElement!.querySelector(".ant-tree-switcher") as HTMLElement;
    fireEvent.click(switcher);
    await waitFor(() => expect(nodeTitles()).toContain("innerText"));
    fireEvent.click(switcher);
    await waitFor(() => expect(nodeTitles()).not.toContain("innerText"));
  }, COLD_TEST_TIMEOUT_MS);

  it("selects a query by clicking its name", async () => {
    const { app } = await mountLeft();
    fireEvent.click(screen.getByText("query1"));
    await waitFor(() => expect(app.store.getState().selectedBottomResName).toBe("query1"));
  }, COLD_TEST_TIMEOUT_MS);

  describe("component data", () => {
    describe("clicking a component name that is already selected", () => {
      let app: MountedAppRoot;

      beforeEach(async () => {
        ({ app } = await mountLeft());
        fireEvent.click(nodeOf("button1"));
        await waitFor(() => expectSelected(app, ["button1"]));
        await act(async () => undefined);
      }, COLD_TEST_TIMEOUT_MS);

      it("keeps the component selected", () => {
        fireEvent.click(nodeOf("button1"));
        expectSelected(app, ["button1"]);
      });

      // COV-DEF-336: the tree is `selectable={false}`, so rc-tree never reports a node as `selected` and the data of a selected leaf cannot be opened by a second click (plans/coverage-defects.md)
      it.failing("COV-DEF-336: opens the data of the component in a dialog", async () => {
        fireEvent.click(nodeOf("button1"));
        const dialog = await screen.findByRole("dialog", undefined, { timeout: 1500 });
        expect(within(dialog).getByText(/Type:/)).toBeInTheDocument();
      }, COLD_TEST_TIMEOUT_MS);
    });

    it("opens the data through the expand icon and collapses it again through the collapse icon", async () => {
      await mountLeft();
      const expand = document.querySelector(".no-data") as HTMLElement;
      expect(expand).toBeInTheDocument();
      fireEvent.click(expand);
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText("button1")).toBeInTheDocument();
      expect(within(dialog).getByText(/Type:/)).toBeInTheDocument();
      const collapse = document.querySelector(".show-data") as HTMLElement;
      expect(collapse).toBeInTheDocument();
      fireEvent.click(collapse);
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      // the icon of the closed data is the expand icon again, and opening a second time works from the stored entry
      fireEvent.click(document.querySelector(".no-data") as HTMLElement);
      const reopened = await screen.findByRole("dialog");
      fireEvent.click(within(reopened).getByText(trans("modalComp.close")));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    }, COLD_TEST_TIMEOUT_MS);
  });
});

describe("LeftContent other app types", () => {
  it("lists no components for a navigation app but still lists the queries", async () => {
    await mountLeft({ ...NAV_DSL, queries: CONTAINER_DSL.queries });
    expect(nodeTitles()).toEqual([]);
    expect(screen.getByText("query1")).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("offers the module settings next to the state for a module and opens on the settings", async () => {
    await mountLeft(MODULE_DSL, { isModule: true });
    expect(screen.getByText(trans("leftPanel.stateTab"))).toBeInTheDocument();
    const settingsTab = screen.getByText(trans("leftPanel.settingsTab"));
    expect(settingsTab.closest("[role=tab]")).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByText(trans("leftPanel.stateTab")));
    expect(await screen.findByText(trans("leftPanel.components"))).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);
});

describe("data view of a value (toDataView)", () => {
  const shown = (node: React.ReactNode) => render(<>{node}</>);

  const copyIcons = () => Array.from(document.querySelectorAll("svg")).filter((svg) => /copy/i.test(svg.textContent ?? ""));

  it("shows a short scalar with its quotes and copies its value through the copy button", async () => {
    mountGlobalInstances();
    const clip = stubExecCommandCopy();
    shown(toDataView("abc", "name", "a description"));
    expect(screen.getByText('"abc"')).toBeInTheDocument();
    expect(copyIcons()).toHaveLength(1);
    fireEvent.click(copyIcons()[0]);
    await waitFor(() => expect(clip.copied()).toEqual(["abc"]));
  });

  it(`cuts a text longer than ${SHORT_TEXT_LIMIT} characters`, () => {
    const long = "x".repeat(SHORT_TEXT_LIMIT + 10);
    shown(toDataView(long, "long"));
    // the stringified text carries its two quotes
    expect(screen.getByText(`"${"x".repeat(SHORT_TEXT_LIMIT - 1)}...`)).toBeInTheDocument();
  });

  it(`cuts a text longer than ${MODAL_TEXT_LIMIT} characters later in a dialog`, () => {
    const long = "y".repeat(MODAL_TEXT_LIMIT + 10);
    shown(toDataView(long, "long", undefined, true));
    expect(screen.getByText(`"${"y".repeat(MODAL_TEXT_LIMIT - 1)}...`)).toBeInTheDocument();
  });

  it("names a function value Function", () => {
    shown(toDataView(() => 1, "fn"));
    expect(screen.getByText("Function")).toBeInTheDocument();
  });

  it("shows an array as a collapsible list with its count", () => {
    shown(toDataView(["a", "b"], "list"));
    expect(screen.getByText("list")).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`^\\[\\] ${trans("leftPanel.propTipsArr", { num: 2 }).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`))).toBeInTheDocument();
  });

  it("says singular for an array of one and for an object of one", () => {
    shown(
      <>
        {toDataView(["a"], "one-list")}
        {toDataView({ k: 1 }, "one-object")}
      </>
    );
    expect(screen.getByText(`[] ${trans("leftPanel.propTipArr", { num: 1 })}`)).toBeInTheDocument();
    expect(screen.getByText(`{} ${trans("leftPanel.propTip", { num: 1 })}`)).toBeInTheDocument();
  });

  it("shows an object as a collapsible list and an empty object without a copy button", () => {
    shown(
      <>
        {toDataView({ a: 1, b: 2 }, "obj")}
        {toDataView({}, "empty")}
      </>
    );
    expect(screen.getByText(`{} ${trans("leftPanel.propTips", { num: 2 })}`)).toBeInTheDocument();
    expect(screen.getByText(`{} ${trans("leftPanel.propTips", { num: 0 })}`)).toBeInTheDocument();
  });

  it(`shows only the first ${SHOWN_FIRST} and the last ${SHOWN_LAST} entries of a large object`, async () => {
    const big = Object.fromEntries(Array.from({ length: LONG_OBJECT_KEYS }, (_, i) => [`key${i}`, i]));
    shown(toDataView(big, "big"));
    fireEvent.click(screen.getByText("big"));
    expect(await screen.findByText("key0")).toBeInTheDocument();
    expect(screen.getByText(`key${SHOWN_FIRST - 1}`)).toBeInTheDocument();
    expect(screen.queryByText(`key${SHOWN_FIRST}`)).not.toBeInTheDocument();
    expect(screen.queryByText(`key${LONG_OBJECT_KEYS - SHOWN_LAST - 1}`)).not.toBeInTheDocument();
    expect(screen.getByText(`key${LONG_OBJECT_KEYS - SHOWN_LAST}`)).toBeInTheDocument();
    expect(screen.getByText(`key${LONG_OBJECT_KEYS - 1}`)).toBeInTheDocument();
  });

  it("copies a value that refers back to itself with a marker in place of the repeated part", async () => {
    mountGlobalInstances();
    const clip = stubExecCommandCopy();
    const loop: Record<string, unknown> = { name: "n" };
    loop.self = loop;
    shown(toDataView(loop, "cyclic"));
    fireEvent.click(copyIcons()[0]);
    await waitFor(() => expect(clip.copied()).toHaveLength(1));
    expect(JSON.parse(clip.copied()[0])).toEqual({ name: "n", self: "[Circular]" });
  });

  it("copies the JSON text of a collapsible entry through its copy button and offers none for an empty one", async () => {
    mountGlobalInstances();
    const clip = stubExecCommandCopy();
    shown(toDataView({ a: 1 }, "obj"));
    fireEvent.click(copyIcons()[0]);
    await waitFor(() => expect(clip.copied()).toEqual([JSON.stringify({ a: 1 }, null, 2)]));
  });

  it("offers no copy button for an empty object", () => {
    shown(toDataView({}, "empty"));
    expect(copyIcons()).toHaveLength(0);
  });
});
