import { createApp } from "../../src/api/client";
import { appDsl, button, component, containerOf, jsQuery, recordedHookOf, stackItems, tempState, text } from "../../src/dsl/builders";
import { expect, test } from "../../src/fixtures";
import { EditorPage } from "../../src/pages/EditorPage";
import { containerWithChildren } from "../../src/simple-components/seed";

/**
 * Issue #2203: the three lists of the State view of the left panel ("Active Components", "in-App Modals", "Data Queries in
 * your App") are sorted without regard to case at every nesting level, and one search box above them narrows all three by name
 * (`client/packages/lowcoder/src/pages/editor/LeftContent.tsx`, `leftContentSearch.ts`). The queries list is one flat name sort over queries
 * and temporary states, with no grouping by type (the rows do not show the type). The fixture names are chosen so that a
 * case-sensitive sort (`ZButton` before `aButton`) and a sort grouped by type (`bQuery` before `aState`) would give another
 * order than the expected one.
 */
/** `LEFT_PANEL_SEARCH_TOGGLE_TEST_ID` and `LEFT_PANEL_SEARCH_INPUT_TEST_ID` of `leftContentSearch.ts`. */
const SEARCH_TOGGLE_TEST_ID = "left-panel-search-toggle";
const SEARCH_INPUT_TEST_ID = "left-panel-search-input";
/** The root of the left panel (`className` of `LeftContentWrapper`). */
const LEFT_PANEL = ".cypress-left-content";
/** `leftPanel.modals` and `leftPanel.queries` of `i18n/locales/en.ts`. */
const MODALS_HEADER = "in-App Modals";
const QUERIES_HEADER = "Data Queries in your App";
/**
 * The name of a tree node is the innermost span of `.ant-tree-title > Node > span > span` (`LeftContent.tsx`, `getTreeNode`; `Node` is
 * a span, `styledComponents.tsx`); the wrapper span around it also holds the data control and the title holds the type icon too,
 * so neither one's text is the name. antd gives the tree no role-based name for this.
 */
const TREE_NODE_NAME = ".ant-tree-title > span > span > span";
/** The rows rc-tree adds while a branch expands or collapses (`MotionTreeNode`); none is left when the animation has ended. */
const TREE_MOTION_NODE = ".ant-tree-treenode-motion";
const COMPONENTS_TREE = 0;
const MODALS_TREE = 1;

const SEEDED_COMPONENTS = ["aButton", "bContainer", "ZButton"];
const CONTAINER_CHILDREN = ["cText", "YText"];
const MODAL_NAMES = ["aModal", "toast"];
const QUERY_NAMES = ["aState", "bQuery", "yState", "ZQuery"];
const MATCHING_STATES = ["aState", "yState"];
const SEARCH_IN_CONTAINER = "text";
const SEARCH_IN_ALL_LISTS = "a";
const SELECTED_RESULT = "YText";

test("the left panel lists are sorted and one search box narrows all of them", async ({ page, apiUser }) => {
  const container = {
    ...containerWithChildren("container", {
      body: containerOf(
        stackItems([
          text({ id: "t1", name: "YText", text: "y", testId: "e2e-y-text" }),
          text({ id: "t2", name: "cText", text: "c", testId: "e2e-c-text" }),
        ]),
      ),
    }),
    // the recorded header holds a text component, which the tree would list as a child
    header: { layout: {}, items: {} },
    showHeader: false,
  };
  const items = stackItems([
    button({ id: "b1", name: "ZButton", text: "z", testId: "e2e-z-button" }),
    button({ id: "b2", name: "aButton", text: "a", testId: "e2e-a-button" }),
    component("container", { id: "c1", name: "bContainer", testId: "e2e-b-container", comp: { container } }),
  ]);
  const dsl = appDsl(items, {
    queries: [
      jsQuery({ id: "q1", name: "ZQuery", script: "return 2" }),
      jsQuery({ id: "q2", name: "bQuery", script: "return 1" }),
    ],
    tempStates: [tempState({ id: "s1", name: "yState", value: "0" }), tempState({ id: "s2", name: "aState", value: "0" })],
    hooks: [recordedHookOf("modal", {}, "aModal")],
  });
  const { appId } = await createApp(page.request, { orgId: apiUser.orgId, name: "e2e-left-panel-sort-search", dsl });
  const editor = new EditorPage(page);
  const left = page.locator(LEFT_PANEL);
  const names = (tree: number) => left.locator('[role="tree"]').nth(tree).locator(TREE_NODE_NAME);
  const queries = left.getByText(new RegExp(`^(${QUERY_NAMES.join("|")})$`));
  const toggle = left.getByTestId(SEARCH_TOGGLE_TEST_ID);
  const searchInput = left.getByTestId(SEARCH_INPUT_TEST_ID);
  await editor.open(appId);

  await expect(names(COMPONENTS_TREE), "Components: sorted at the top level").toHaveText(SEEDED_COMPONENTS);
  const containerSwitcher = left.getByRole("treeitem", { name: "bContainer", exact: true }).locator(".ant-tree-switcher");
  await containerSwitcher.click();
  await expect(names(COMPONENTS_TREE), "Components: the container's children are sorted").toHaveText([
    "aButton",
    "bContainer",
    ...CONTAINER_CHILDREN,
    "ZButton",
  ]);
  await expect(names(MODALS_TREE), "Modals: sorted, with the toast hook").toHaveText(MODAL_NAMES);
  await expect(queries, "Queries: one flat name sort over queries and states").toHaveText(QUERY_NAMES);

  // collapse the container again: the search must show its matches anyway, and only the selection may reopen it afterwards.
  // Wait until the expand animation of the tree has ended: a click during it did not collapse the container (8 of 10 runs)
  await expect(left.locator(TREE_MOTION_NODE), "Components: the expand animation has ended").toHaveCount(0);
  await containerSwitcher.click();
  await expect(names(COMPONENTS_TREE), "Components: the container is collapsed before the search").toHaveText(SEEDED_COMPONENTS);

  await toggle.click();
  await searchInput.fill(SEARCH_IN_CONTAINER);
  await expect(names(COMPONENTS_TREE), "the search keeps the container and its matches").toHaveText([
    "bContainer",
    ...CONTAINER_CHILDREN,
  ]);
  await expect(left.getByText(MODALS_HEADER, { exact: true }), "no modal matches: its section is hidden").toBeHidden();
  await expect(left.getByText(QUERIES_HEADER, { exact: true }), "no query matches: its section is hidden").toBeHidden();

  await editor.selectInComponentList(SELECTED_RESULT);

  await searchInput.fill(SEARCH_IN_ALL_LISTS);
  await expect(names(COMPONENTS_TREE), "Components match").toHaveText(["aButton", "bContainer"]);
  await expect(names(MODALS_TREE), "Modals match").toHaveText(MODAL_NAMES);
  await expect(queries, "Queries match").toHaveText(MATCHING_STATES);

  await toggle.click();
  await expect(searchInput, "the search box is gone").toBeHidden();
  // the container was collapsed before the search: it is open again only because the selected result (YText) expands its parents
  await expect(names(COMPONENTS_TREE), "Components: the full list is back").toHaveText([
    "aButton",
    "bContainer",
    ...CONTAINER_CHILDREN,
    "ZButton",
  ]);
  await expect(names(MODALS_TREE), "Modals: the full list is back").toHaveText(MODAL_NAMES);
  await expect(queries, "Queries: the full list is back").toHaveText(QUERY_NAMES);
});
