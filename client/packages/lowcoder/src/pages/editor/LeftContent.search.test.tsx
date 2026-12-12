import "@testing-library/jest-dom";
import { act, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import {
  LEFT_PANEL_SEARCH_EMPTY_TEST_ID,
  LEFT_PANEL_SEARCH_INPUT_TEST_ID,
  LEFT_PANEL_SEARCH_TOGGLE_TEST_ID,
} from "./leftContentSearch";

/** Sorting and searching of the left panel State view (#2203). */

jest.mock("i18n", () => ({ trans: (key: string) => key }));

let mockStore: { getState: () => { setSelectedCompNames: (names: Set<string>) => void } };
jest.mock("comps/hooks/hookSelection", () => ({
  // the real one also syncs the overlay visibility on the editor state
  selectCompsFromLeftPanel: (_editorState: unknown, names: Set<string>) =>
    mockStore.getState().setSelectedCompNames(names),
}));

const { EditorContext } = require("comps/editorState");
const { EditorStoreProvider, createEditorStore } = require("comps/editorStore");
const { LeftContent } = require("pages/editor/LeftContent");

const LOG_TAG = "[LeftContent.search]";
const APP_TYPE_APPLICATION = 1;
const QUERY_TYPE = "query";
const STATE_TYPE = "tempState";
const SECTION_QUERIES = "leftPanel.queries";
const SECTION_MODALS = "leftPanel.modals";
const SECTION_GLOBALS = "leftPanel.globals";
const SECTION_COMPONENTS = "leftPanel.components";
const COMPONENT_TYPE = "button";

beforeAll(() => {
  // antd asks the window for media queries, which jsdom lacks; plain functions survive `resetMocks`
  const nothing = () => undefined;
  window.matchMedia = (() => ({
    matches: false,
    addListener: nothing,
    removeListener: nothing,
    addEventListener: nothing,
    removeEventListener: nothing,
  })) as unknown as typeof window.matchMedia;
});

const item = (name: string) => ({
  children: { name: { getView: () => name }, compType: { getView: () => COMPONENT_TYPE } },
});
const treeOf = (names: string[], children: Record<string, any> = {}) => ({
  items: Object.fromEntries(names.map((name) => [name, item(name)])),
  children,
});
const componentTree = () =>
  treeOf(["Zeta", "alpha", "alphaButton", "beta"], { beta: treeOf(["yInner", "bInner"]) });
const modalTree = () => treeOf(["zetaModal", "alphaModal"]);
const bottomRes = (name: string, type: string) => ({ name, type, data: {}, dataDesc: {} });

function mount() {
  const store = createEditorStore();
  mockStore = store;
  const editorState: any = {
    getAppType: () => APP_TYPE_APPLICATION,
    uiCompInfoList: () => [],
    getUIComp: () => ({ getTree: componentTree }),
    getHooksComp: () => ({ getUITree: modalTree }),
    selectedComps: (names: Set<string>) => Object.fromEntries([...names].map((name) => [name, {}])),
    bottomResComInfoList: () => [
      bottomRes("query2", QUERY_TYPE),
      bottomRes("Query1", QUERY_TYPE),
      bottomRes("alphaQuery", QUERY_TYPE),
      bottomRes("zetaState", STATE_TYPE),
    ],
    hooksCompInfoList: () => [],
    setSelectedBottomRes() {},
  };
  const view = render(
    <EditorStoreProvider store={store}>
      <EditorContext.Provider value={editorState}>
        <LeftContent uiComp={{ getModuleLayoutComp: () => undefined } as any} />
      </EditorContext.Provider>
    </EditorStoreProvider>
  );
  return { store, ...view };
}

/** The names of one tree's nodes, read from the name span of each title (title > Node > wrapper > name; the wrapper also holds the data control). */
function treeNames(treeIndex: number): string[] {
  const trees = document.querySelectorAll('[role="tree"]');
  const names = Array.from(trees[treeIndex]?.querySelectorAll(".ant-tree-title") ?? []).map((title) =>
    (title.querySelector(":scope > span > span > span")?.textContent ?? "").trim()
  );
  console.log(LOG_TAG, `tree ${treeIndex}`, names);
  return names;
}
const COMPONENTS_TREE = 0;
const MODALS_TREE = 1;

const queryNames = (): string[] => {
  const names = ["alphaQuery", "Query1", "query2", "zetaState"].filter((name) => screen.queryByText(name));
  const ordered = names.sort(
    (a, b) =>
      (screen.getByText(a).compareDocumentPosition(screen.getByText(b)) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)
  );
  console.log(LOG_TAG, "queries", ordered);
  return ordered;
};

const toggle = () => fireEvent.click(screen.getByTestId(LEFT_PANEL_SEARCH_TOGGLE_TEST_ID));
const typeSearch = (value: string) =>
  fireEvent.change(screen.getByTestId(LEFT_PANEL_SEARCH_INPUT_TEST_ID), { target: { value } });

function switcherOf(treeIndex: number, name: string): HTMLElement {
  const nodes = Array.from(
    document.querySelectorAll('[role="tree"]')[treeIndex].querySelectorAll(".ant-tree-treenode")
  );
  const node = nodes.find((n) => (n.querySelector(".ant-tree-title > span > span > span")?.textContent ?? "").trim() === name);
  return node?.querySelector(".ant-tree-switcher") as HTMLElement;
}

describe("LeftContent sort and search (#2203)", () => {
  test("case 1: sorted, and a selection after mount expands its container", () => {
    const { store } = mount();
    act(() => store.getState().setSelectedCompNames(new Set(["yInner"])));
    expect(treeNames(COMPONENTS_TREE)).toEqual(["alpha", "alphaButton", "beta", "bInner", "yInner", "Zeta"]);
    expect(queryNames()).toEqual(["alphaQuery", "Query1", "query2", "zetaState"]);
  });

  test("case 2: a search narrows one list and hides the sections without a match", () => {
    const { store } = mount();
    act(() => store.getState().setSelectedCompNames(new Set()));
    toggle();
    typeSearch("inner");
    expect(treeNames(COMPONENTS_TREE)).toEqual(["beta", "bInner", "yInner"]);
    expect(screen.queryByText(SECTION_QUERIES)).toBeNull();
    expect(screen.queryByText(SECTION_MODALS)).toBeNull();
    expect(screen.getByText(SECTION_GLOBALS)).toBeInTheDocument();
  });

  test("case 3: a search across all lists shows each section with its matches only", () => {
    mount();
    toggle();
    typeSearch("ALPHA");
    expect(screen.getByText(SECTION_COMPONENTS)).toBeInTheDocument();
    expect(screen.getByText(SECTION_MODALS)).toBeInTheDocument();
    expect(screen.getByText(SECTION_QUERIES)).toBeInTheDocument();
    expect(treeNames(COMPONENTS_TREE)).toEqual(["alpha", "alphaButton"]);
    expect(treeNames(MODALS_TREE)).toEqual(["alphaModal"]);
    expect(queryNames()).toEqual(["alphaQuery"]);
    ["Zeta", "zetaModal", "query2", "zetaState"].forEach((name) => expect(screen.queryByText(name)).toBeNull());
  });

  test("case 4: the user's expansion is restored after a fold during the search", () => {
    mount();
    fireEvent.click(switcherOf(COMPONENTS_TREE, "beta"));
    expect(treeNames(COMPONENTS_TREE)).toContain("bInner");
    toggle();
    typeSearch("inner");
    expect(treeNames(COMPONENTS_TREE)).toEqual(["beta", "bInner", "yInner"]);
    fireEvent.click(switcherOf(COMPONENTS_TREE, "beta"));
    expect(treeNames(COMPONENTS_TREE)).toEqual(["beta"]);
    toggle();
    expect(screen.queryByTestId(LEFT_PANEL_SEARCH_INPUT_TEST_ID)).toBeNull();
    expect(treeNames(COMPONENTS_TREE)).toEqual(["alpha", "alphaButton", "beta", "bInner", "yInner", "Zeta"]);
  });

  test("case 5: no match shows the empty line", () => {
    mount();
    toggle();
    typeSearch("zzz");
    expect(screen.getByTestId(LEFT_PANEL_SEARCH_EMPTY_TEST_ID)).toHaveTextContent("leftPanel.searchNoResults");
  });
});
