import { render, screen, waitFor } from "@testing-library/react";
import { Datasource } from "constants/datasourceConstants";
import { DatasourceInfo } from "api/datasourceApi";
import { BottomResTypeEnum } from "types/bottomRes";
import { mountAppRoot, EMPTY_APP_DSL } from "test/compHarness.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { JSONValue } from "util/jsonTypes";
import { QueryGeneralPropertyView, QueryPropertyView } from "comps/queries/queryComp/queryPropertyView";

// Phase-local helpers of the query property panel tests (client coverage phase 18): a panel of a query that lives in a real app
// root, with the datasources of the test in the redux state, and readers for the ant selects and checkboxes the panel draws.
// Limits: the comps module cycle must be loaded first by the test (`import "comps/queries/queryComp"` before this file).

export const QUERY_NAME = "q1";
export const DATASOURCE_ID = "ds-1";
export const OTHER_DATASOURCE_ID = "ds-2";

export type Panel = typeof QueryPropertyView | typeof QueryGeneralPropertyView;

export const queryDsl = (extra: Record<string, unknown> = {}, name = QUERY_NAME) => ({
  id: `id-${name}`,
  name,
  compType: "mysql",
  datasourceId: DATASOURCE_ID,
  comp: {},
  triggerType: "manual",
  ...extra,
});

export const datasource = (id: string, type: string, config: unknown = {}, extra: Partial<Datasource> = {}, edit = true): DatasourceInfo => ({
  edit,
  datasource: { id, name: `${type}-${id}`, type, creationSource: 0, datasourceConfig: config, ...extra } as unknown as Datasource,
});

export const MYSQL_TYPE = { id: "mysql", name: "MySQL" };
export const POSTGRES_TYPE = { id: "postgres", name: "PostgreSQL" };

export type Options = {
  queries?: unknown[];
  datasources?: DatasourceInfo[];
  types?: unknown[];
  orgDev?: boolean;
  Panel?: Panel;
  panelProps?: Record<string, unknown>;
  /** Which query of `queries` the panel shows. */
  index?: number;
  /** The name of the query selected in the bottom panel of the editor. */
  selected?: string;
};

/** A property panel of a query that lives in a real app root, with the datasources of the test in the redux state. */
export async function renderPanel(options: Options = {}) {
  const queries = options.queries ?? [queryDsl()];
  const app = await mountAppRoot({ ...(EMPTY_APP_DSL as object), queries } as unknown as JSONValue);
  if (options.selected) {
    app.store.getState().setSelectedBottomRes(options.selected, BottomResTypeEnum.Query);
  }
  const { store } = createTestStore({
    preloadedState: {
      entities: { datasource: { data: options.datasources ?? [] }, plugins: { data: options.types ?? [] } },
      ui: { users: { user: { orgDev: options.orgDev ?? false } } },
    } as any,
  });
  const Panel = (options.Panel ?? QueryPropertyView) as any;
  const query = () => app.root().children.queries.getView()[options.index ?? 0];
  const view = render(app.wrap(() => <Panel comp={query()} {...options.panelProps} />, store));
  const user = setupUser();
  return { app, store, view, user, query };
}

/** The ant select whose shown value is `shown`. */
export const selectShowing = (shown: string | RegExp) => {
  const select = screen.getByText(shown, { selector: ".ant-select-selection-item *, .ant-select-selection-item" }).closest(".ant-select");
  if (!select) {
    throw new Error(`no select shows ${String(shown)}`);
  }
  return select as HTMLElement;
};

/**
 * What an option of an open list says: the text of its label without the icon's file name the test renderer shows for an svg and
 * without the Edit button a data source option carries.
 */
const textOfOption = (option: Element) => (option.textContent ?? "").replace(/^[\w-]+\.svg/, "").replace(/Edit$/, "").trim();

const openOptions = () => Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option"));

export const optionNamed = (text: string) => {
  const found = openOptions().find((option) => textOfOption(option) === text);
  if (!found) {
    throw new Error(`no option "${text}" in the open list: ${openOptions().map(textOfOption)}`);
  }
  return found;
};

/** The ant select that sits next to the label `label` (a lowcoder dropdown draws its label before its select). */
export const selectLabeled = (label: string) => {
  let node: HTMLElement | null = screen.getByText(label);
  while (node && !node.querySelector(".ant-select")) {
    node = node.parentElement;
  }
  if (!node) {
    throw new Error(`no select next to the label ${label}`);
  }
  return node.querySelector(".ant-select") as HTMLElement;
};

export type User = ReturnType<typeof setupUser>;

/** Opens an ant select (the element, or the one that shows `shown`) and returns a reader of the labels of its options. */
export async function openSelect(user: User, select: HTMLElement | string | RegExp) {
  const element = select instanceof HTMLElement ? select : selectShowing(select);
  await user.click(element.querySelector(".ant-select-selector") as HTMLElement);
  await waitFor(() => expect(document.querySelectorAll(".ant-select-item-option").length).toBeGreaterThan(0));
  return () => openOptions().map(textOfOption);
}

export async function choose(user: User, select: HTMLElement | string | RegExp, option: string) {
  await openSelect(user, select);
  await user.click(await waitFor(() => optionNamed(option)));
}

/** The checkbox drawn for the option labelled `label` (the label text is not inside the `<label>` of the checkbox). */
export const checkboxLabeled = (label: string) => {
  let node: HTMLElement | null = screen.getByText(label);
  while (node && !node.querySelector('input[type="checkbox"]')) {
    node = node.parentElement;
  }
  if (!node) {
    throw new Error(`no checkbox next to the label ${label}`);
  }
  return node.querySelector('input[type="checkbox"]') as HTMLInputElement;
};

export const RUN_BUTTON = { name: /Run$/ };

export const tab = (title: string) => screen.getByText(title);


/** The labels the property view draws, in the order of the page (the tooltip labels of the query rows and controls). */
export const drawnLabels = () => Array.from(document.querySelectorAll(".tooltipLabel")).map((label) => (label.textContent ?? "").trim());
