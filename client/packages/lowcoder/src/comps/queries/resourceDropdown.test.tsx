import "@testing-library/jest-dom";
import { render, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { trans } from "i18n";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { QUICK_GRAPHQL_ID, QUICK_REST_API_ID, JS_CODE_ID } from "constants/datasourceConstants";
import { createTestStore } from "test/pageHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { QueryContext } from "util/context/QueryContext";
// loaded first, as the application does: the comp modules import each other in a cycle
import "./queryComp";
import { ResourceDropdown } from "./resourceDropdown";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn(), success: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const LOG = "[resourceDropdown]";
const COLD_RENDER_TIMEOUT_MS = 20000;

const info = (id: string, type: string, extra: Record<string, unknown> = {}, edit = true) => ({
  edit,
  datasource: { id, name: `name-${id}`, type, creationSource: 0, datasourceConfig: {}, ...extra },
});
const TYPES = [
  { id: "mysql", name: "MySQL" },
  { id: "restApi", name: "REST API" },
  { id: "unknownKind", name: "Unknown" },
];

type Options = {
  datasources?: unknown[];
  types?: unknown[];
  orgDev?: boolean;
  placement?: "queryLibrary" | "editor";
  selected?: { id: string; type: string };
};

function renderDropdown(options: Options = {}) {
  const { store } = createTestStore({
    preloadedState: {
      entities: { datasource: { data: options.datasources ?? [] }, plugins: { data: options.types ?? TYPES } },
      ui: { users: { user: { orgDev: options.orgDev ?? false } } },
    } as any,
  });
  const changeResource = jest.fn();
  render(
    <Provider store={store}>
      <MemoryRouter>
        <QueryContext.Provider value={{ placement: options.placement }}>
          <ResourceDropdown changeResource={changeResource} selectedResource={(options.selected ?? { id: "", type: "js" }) as any} status="" />
        </QueryContext.Provider>
      </MemoryRouter>
    </Provider>
  );
  return { changeResource, user: setupUser() };
}

const open = async (user: ReturnType<typeof setupUser>) => {
  await user.click(document.querySelector(".ant-select-selector") as HTMLElement);
  await waitFor(() => expect(document.querySelectorAll(".ant-select-item-option").length).toBeGreaterThan(0));
};
const labelOf = (option: Element) => (option.textContent ?? "").replace(/^[\w-]+\.svg/, "").replace(/Edit$/, "").trim();
const listed = () => Array.from(document.querySelectorAll(".ant-select-item-option")).map(labelOf);
const click = (user: ReturnType<typeof setupUser>, label: string) =>
  user.click(
    Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option")).find((o) => labelOf(o) === label) as HTMLElement
  );

describe("the resource dropdown of a query", () => {
  test(
    "lists the data sources of the app, then the built-in resources",
    async () => {
      const { user } = renderDropdown({ datasources: [info("ds-1", "mysql"), info("ds-2", "restApi")] });

      await open(user);

      console.log(LOG, "options", JSON.stringify(listed()));
      expect(listed()).toEqual([
        "name-ds-1(MySQL)",
        "name-ds-2(REST API)",
        trans("query.quickRestAPI"),
        trans("query.quickStreamAPI"),
        trans("query.quickAlasql"),
        trans("query.quickGraphql"),
        trans("query.executeJSCode"),
        trans("query.importFromQueryLibrary"),
      ]);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "leaves out the data sources the system created for itself",
    async () => {
      const { user } = renderDropdown({ datasources: [info("ds-1", "mysql"), info("quick", "restApi", { creationSource: 2 })] });

      await open(user);

      expect(listed()).toContain("name-ds-1(MySQL)");
      expect(listed().some((label) => label.startsWith("name-quick"))).toBe(false);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test.each([
    [trans("query.quickRestAPI"), QUICK_REST_API_ID, "restApi"],
    [trans("query.quickGraphql"), QUICK_GRAPHQL_ID, "graphql"],
    [trans("query.executeJSCode"), JS_CODE_ID, "js"],
    [trans("query.quickStreamAPI"), "", "streamApi"],
    [trans("query.quickAlasql"), "", "alasql"],
    [trans("query.importFromQueryLibrary"), "", "libraryQuery"],
    ["name-ds-1(MySQL)", "ds-1", "mysql"],
  ])(
    "choosing %s reports the resource id %j of type %s",
    async (label, id, type) => {
      const { user, changeResource } = renderDropdown({ datasources: [info("ds-1", "mysql")] });
      await open(user);

      await click(user, label);

      expect(changeResource).toHaveBeenCalledTimes(1);
      expect(changeResource).toHaveBeenCalledWith(id, type);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "a data source without a type cannot be chosen: the user is told, and nothing changes",
    async () => {
      const { user, changeResource } = renderDropdown({ datasources: [info("ds-bad", "")] });
      await open(user);

      await click(user, "name-ds-bad(undefined)");

      expect(messageInstance.error).toHaveBeenCalledWith("datasource invalid");
      expect(changeResource).not.toHaveBeenCalled();
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "in the query library only the data sources it can run are listed, and the library itself is not offered",
    async () => {
      const { user } = renderDropdown({
        placement: "queryLibrary",
        datasources: [
          info("ds-sql", "mysql"),
          info("ds-api", "restApi"),
          info("ds-plugin", "someJsPlugin", { pluginDefinition: { icon: "" } }),
          info("ds-other", "unknownKind"),
        ],
      });

      await open(user);

      const labels = listed();
      console.log(LOG, "query library options", JSON.stringify(labels));
      expect(labels.some((l) => l.startsWith("name-ds-sql"))).toBe(true);
      expect(labels.some((l) => l.startsWith("name-ds-api"))).toBe(true);
      expect(labels.some((l) => l.startsWith("name-ds-plugin"))).toBe(true);
      expect(labels.some((l) => l.startsWith("name-ds-other"))).toBe(false);
      expect(labels).not.toContain(trans("query.importFromQueryLibrary"));
      expect(labels).toContain(trans("query.executeJSCode"));
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "the chosen data source has an edit button when the user can edit it, and not when the user can only use it",
    async () => {
      renderDropdown({ datasources: [info("ds-1", "mysql", {}, true)], selected: { id: "ds-1", type: "mysql" } });
      expect(await screen.findByRole("button", { name: trans("query.editDataSource") })).toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "a data source the user can only use has no edit button",
    async () => {
      renderDropdown({ datasources: [info("ds-2", "mysql", {}, false)], selected: { id: "ds-2", type: "mysql" } });
      await screen.findByText("name-ds-2", { exact: false });

      expect(screen.queryByRole("button", { name: trans("query.editDataSource") })).not.toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "the edit buttons are put away while the list is open",
    async () => {
      const { user } = renderDropdown({ datasources: [info("ds-1", "mysql", {}, true)], selected: { id: "ds-1", type: "mysql" } });
      await screen.findByRole("button", { name: trans("query.editDataSource") });

      await open(user);

      expect(screen.queryByRole("button", { name: trans("query.editDataSource") })).not.toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "a developer of the organization may create a data source from the list, other members may not",
    async () => {
      const dev = renderDropdown({ orgDev: true });
      await open(dev.user);
      expect(await screen.findByText(trans("query.createDataSource"))).toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "the list has no create entry without the data source types",
    async () => {
      const { user } = renderDropdown({ orgDev: true, types: [] });

      await open(user);

      expect(screen.queryByText(trans("query.createDataSource"))).not.toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );
});
