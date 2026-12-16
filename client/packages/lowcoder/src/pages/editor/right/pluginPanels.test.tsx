import "@testing-library/jest-dom";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import axios from "axios";
import { ReactElement } from "react";
import { createTestStore, renderPage } from "test/pageHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { stubAxios } from "test/httpBoundary.test.helpers";
import { mountGlobalInstances } from "test/editorShell/editorShell.test.helpers";
import { NPM_PLUGIN_ASSETS_BASE_URL, NPM_REGISTRY_URL } from "constants/npmPlugins";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { PUBLIC_APP_ID } from "constants/publicApp";
import { trans } from "i18n";
import { draggingUtils } from "layout/draggingUtils";
import PluginPanel from "pages/editor/right/PluginPanel";
import TemplatePanel from "pages/editor/right/TemplatePanel";
import { RightContext } from "pages/editor/right/rightContext";

const LOG_TAG = "[pluginPanels]";
const COLD_TEST_TIMEOUT_MS = 20000;
const ORG_ID = "org-1";
const APP_ID = "app-77";
const PACKAGE = "lowcoder-chart-pack";
const OTHER_PACKAGE = "second-pack";
const PACKAGE_URL = `https://www.npmjs.com/package/${PACKAGE}`;
const VERSION = "1.4.0";
const LAYOUT = { w: 7, h: 9 };

const packageMeta = (name: string, comps: Record<string, object>) => ({
  name,
  versions: { [VERSION]: { name, version: VERSION, lowcoder: { entry: "index.js", description: "", comps } } },
  "dist-tags": { latest: VERSION },
});
const COMPS = {
  barChart: { name: "Bar chart", description: "bars", icon: "bar.png", layoutInfo: LAYOUT },
  pie: { name: "Pie", description: "", icon: "", layoutInfo: { w: 3, h: 3 } },
};
const registryUrl = (name: string) => `${NPM_REGISTRY_URL}/${APP_ID}/${name}`;

type Variant = {
  label: string;
  Panel: () => ReactElement;
  settingKey: "npmPlugins" | "npmTemplates";
  empty: string;
  addButton: string;
  title: string;
  existed: string;
  remove: string;
};

const VARIANTS: Variant[] = [
  {
    label: "PluginPanel",
    Panel: PluginPanel,
    settingKey: "npmPlugins",
    empty: "rightPanel.emptyPlugins",
    addButton: "npm.addPluginBtnText",
    title: "rightPanel.pluginListTitle",
    existed: "npm.pluginExisted",
    remove: "npm.removePluginBtnText",
  },
  {
    label: "TemplatePanel",
    Panel: TemplatePanel,
    settingKey: "npmTemplates",
    empty: "rightPanel.emptyTemplates",
    addButton: "npm.addTemplateBtnText",
    title: "rightPanel.templateListTitle",
    existed: "npm.templateExisted",
    remove: "npm.removeTemplateBtnText",
  },
] as any;

function dispatched(store: { dispatch: jest.Mock }, type: string) {
  return store.dispatch.mock.calls.map(([action]) => action).filter((action) => action?.type === type);
}

function mountPanel(variant: Variant, options: { settings?: string[]; search?: string; onDrag?: jest.Mock; publicApp?: boolean } = {}) {
  mountGlobalInstances();
  const { store } = createTestStore({
    preloadedState: {
      ui: {
        users: { user: { currentOrgId: ORG_ID } },
        commonSettings: { settings: { [variant.settingKey]: options.settings } },
        application: options.publicApp ? { currentApplication: { applicationId: PUBLIC_APP_ID } } : {},
      },
    } as any,
  });
  const dispatch = jest.spyOn(store, "dispatch");
  registerRestorer(() => dispatch.mockRestore());
  const onDrag = options.onDrag ?? jest.fn();
  const Panel = variant.Panel;
  const view = renderPage(
    <RightContext.Provider value={{ searchValue: options.search ?? "", onDrag }}>
      <Panel />
    </RightContext.Provider>,
    { store, route: `/${APP_ID}`, path: "/:applicationId" }
  );
  return { store: store as unknown as { dispatch: jest.Mock }, view, onDrag };
}

describe.each(VARIANTS)("$label", (variant) => {
  const mount = (options?: Parameters<typeof mountPanel>[1]) => mountPanel(variant, options);

  it("shows the empty hint and the add button when nothing is configured", () => {
    stubAxios({});
    mount();
    expect(screen.getByText(trans(variant.title))).toBeInTheDocument();
    expect(screen.getByText(trans(variant.empty))).toBeInTheDocument();
    expect(screen.getByText(trans(variant.addButton)).closest("button") as HTMLElement).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("lists each package once under its normalised name and loads its components from the registry", async () => {
    const http = stubAxios({
      get: {
        [registryUrl(PACKAGE)]: packageMeta(PACKAGE, COMPS),
        [registryUrl(OTHER_PACKAGE)]: packageMeta(OTHER_PACKAGE, {}),
      },
    });
    mount({ settings: [PACKAGE_URL, OTHER_PACKAGE] });
    expect(screen.queryByText(trans(variant.empty))).not.toBeInTheDocument();
    expect(screen.getByText(PACKAGE)).toBeInTheDocument();
    expect(screen.getByText(OTHER_PACKAGE)).toBeInTheDocument();
    expect(await screen.findByText("Bar chart")).toBeInTheDocument();
    expect(screen.getByText("Pie")).toBeInTheDocument();
    expect(await screen.findByText("No components found.")).toBeInTheDocument();
    console.log(LOG_TAG, variant.label, "requests", http.calls().map((call) => call.url));
    expect(http.callsTo("get", registryUrl(PACKAGE))).toHaveLength(1);
    expect(screen.getAllByText("v" + VERSION, { exact: false, selector: ".module-desc span" })).toHaveLength(2);
  }, COLD_TEST_TIMEOUT_MS);

  it("shows Loading while the registry has not answered", async () => {
    stubAxios({ get: { [registryUrl(PACKAGE)]: () => new Promise(() => undefined) } });
    mount({ settings: [PACKAGE] });
    expect(await screen.findByText("Loading...")).toBeInTheDocument();
    expect(screen.queryByText("No components found.")).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("shows the icon of a component from the package assets, or the default icon without one", async () => {
    stubAxios({ get: { [registryUrl(PACKAGE)]: packageMeta(PACKAGE, COMPS) } });
    mount({ settings: [PACKAGE] });
    const bar = await screen.findByAltText("Bar chart");
    expect(bar).toHaveAttribute("src", `${NPM_PLUGIN_ASSETS_BASE_URL}/${APP_ID}/${PACKAGE}@${VERSION}/bar.png`);
    expect(screen.queryByAltText("Pie")).not.toBeInTheDocument();
    expect(screen.getByText("No description.")).toBeInTheDocument();
    expect(screen.getByText("bars")).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("the search text keeps the components whose name contains it, case-insensitively", async () => {
    stubAxios({ get: { [registryUrl(PACKAGE)]: packageMeta(PACKAGE, COMPS) } });
    mount({ settings: [PACKAGE], search: "BAR" });
    expect(await screen.findByText("Bar chart")).toBeInTheDocument();
    expect(screen.queryByText("Pie")).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("a search that matches no component shows the not-found hint", async () => {
    stubAxios({ get: { [registryUrl(PACKAGE)]: packageMeta(PACKAGE, COMPS) } });
    mount({ settings: [PACKAGE], search: "zzz" });
    expect(await screen.findByText("No components found.")).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("dragging a component hands its remote type and size to the canvas", async () => {
    stubAxios({ get: { [registryUrl(PACKAGE)]: packageMeta(PACKAGE, COMPS) } });
    const { onDrag } = mount({ settings: [PACKAGE] });
    const item = (await screen.findByTestId(`insert-comp-remote#npm#${PACKAGE}@${VERSION}#barChart`)) as HTMLElement;
    const dataTransfer = { setData: jest.fn(), setDragImage: jest.fn() };
    fireEvent.dragStart(item, { dataTransfer });
    const type = `remote#npm#${PACKAGE}@${VERSION}#barChart`;
    expect(dataTransfer.setData).toHaveBeenCalledWith("compType", type);
    expect(draggingUtils.getData("compType")).toBe(type);
    expect(draggingUtils.getData("compLayout")).toEqual(LAYOUT);
    expect(onDrag).toHaveBeenCalledWith(type);
    draggingUtils.clearData();
  }, COLD_TEST_TIMEOUT_MS);

  it("removing a package saves the list without it", async () => {
    stubAxios({ get: { [registryUrl(PACKAGE)]: packageMeta(PACKAGE, COMPS), [registryUrl(OTHER_PACKAGE)]: packageMeta(OTHER_PACKAGE, {}) } });
    const { store } = mount({ settings: [PACKAGE_URL, OTHER_PACKAGE] });
    await screen.findByText("Bar chart");
    // the list holds the raw entry (the URL), not the normalised name
    fireEvent.click(screen.getAllByText(trans(variant.remove))[0]);
    const saves = dispatched(store, ReduxActionTypes.SET_COMMON_SETTING);
    expect(saves).toHaveLength(1);
    expect(saves[0].payload).toEqual({ orgId: ORG_ID, isPublicApp: false, data: { key: variant.settingKey, value: [OTHER_PACKAGE] } });
  }, COLD_TEST_TIMEOUT_MS);

  describe("adding a package", () => {
    const nameInput = () => document.querySelector(".ant-modal input") as HTMLInputElement;
    const openAddModal = async () => {
      fireEvent.click(screen.getByText(trans(variant.addButton)).closest("button") as HTMLElement);
      await waitFor(() => expect(nameInput()).toBeTruthy());
    };
    const confirmButton = () => within(document.querySelector(".ant-modal") as HTMLElement).getByRole("button", { name: trans("ok") });

    it("saves the existing list plus the new package, and closes the dialog", async () => {
      stubAxios({ get: { [registryUrl(PACKAGE)]: packageMeta(PACKAGE, COMPS) } });
      const { store } = mount({ settings: [PACKAGE] });
      await openAddModal();
      fireEvent.change(nameInput(), { target: { value: "@scope/new-pack" } });
      fireEvent.click(confirmButton());
      const saves = dispatched(store, ReduxActionTypes.SET_COMMON_SETTING);
      expect(saves).toHaveLength(1);
      expect(saves[0].payload.data).toEqual({ key: variant.settingKey, value: [PACKAGE, "@scope/new-pack"] });
      await waitFor(() => expect(document.querySelector(".ant-modal-wrap")).not.toBeVisible());
    }, COLD_TEST_TIMEOUT_MS);

    it("the first package starts a list when none was configured, and the Enter key confirms", async () => {
      stubAxios({});
      const { store } = mount();
      await openAddModal();
      fireEvent.change(nameInput(), { target: { value: PACKAGE_URL } });
      fireEvent.keyDown(nameInput(), { key: "Enter", code: "Enter", keyCode: 13 });
      const saves = dispatched(store, ReduxActionTypes.SET_COMMON_SETTING);
      expect(saves).toHaveLength(1);
      expect(saves[0].payload.data.value).toEqual([PACKAGE_URL]);
    }, COLD_TEST_TIMEOUT_MS);

    it("an empty name saves nothing", async () => {
      stubAxios({});
      const { store } = mount();
      await openAddModal();
      fireEvent.click(confirmButton());
      expect(dispatched(store, ReduxActionTypes.SET_COMMON_SETTING)).toHaveLength(0);
    }, COLD_TEST_TIMEOUT_MS);

    it("a name that is no npm package name is refused with a message", async () => {
      stubAxios({});
      const { store } = mount();
      await openAddModal();
      fireEvent.change(nameInput(), { target: { value: "Not A Package!" } });
      fireEvent.click(confirmButton());
      expect(await screen.findByText(trans("npm.invalidNpmPackageName"))).toBeInTheDocument();
      expect(dispatched(store, ReduxActionTypes.SET_COMMON_SETTING)).toHaveLength(0);
    }, COLD_TEST_TIMEOUT_MS);

    it("a package that is already listed, also under its URL, is refused with a message", async () => {
      stubAxios({ get: { [registryUrl(PACKAGE)]: packageMeta(PACKAGE, COMPS) } });
      const { store } = mount({ settings: [PACKAGE] });
      await openAddModal();
      fireEvent.change(nameInput(), { target: { value: PACKAGE_URL } });
      fireEvent.click(confirmButton());
      expect(await screen.findByText(trans(variant.existed))).toBeInTheDocument();
      expect(dispatched(store, ReduxActionTypes.SET_COMMON_SETTING)).toHaveLength(0);
    }, COLD_TEST_TIMEOUT_MS);

    it("the public editor application saves with the public flag", async () => {
      stubAxios({});
      const { store } = mount({ publicApp: true });
      await openAddModal();
      fireEvent.change(nameInput(), { target: { value: PACKAGE } });
      fireEvent.click(confirmButton());
      expect(dispatched(store, ReduxActionTypes.SET_COMMON_SETTING)[0].payload.isPublicApp).toBe(true);
    }, COLD_TEST_TIMEOUT_MS);

    it("cancelling closes the dialog without saving", async () => {
      stubAxios({});
      const { store } = mount();
      await openAddModal();
      fireEvent.click(within(document.querySelector(".ant-modal") as HTMLElement).getByRole("button", { name: trans("cancel") }));
      await waitFor(() => expect(document.querySelector(".ant-modal-wrap")).not.toBeVisible());
      expect(dispatched(store, ReduxActionTypes.SET_COMMON_SETTING)).toHaveLength(0);
    }, COLD_TEST_TIMEOUT_MS);
  });

  it("an answer with an error status adds no package data and does not break the list", async () => {
    // default axios rejects such an answer before the panel sees it; a client with its own `validateStatus` would not
    const get = jest.spyOn(axios, "get").mockResolvedValue({ status: 404, data: { error: "not found" } });
    registerRestorer(() => get.mockRestore());
    const { store } = mount({ settings: [PACKAGE] });
    await waitFor(() => expect(get).toHaveBeenCalledWith(registryUrl(PACKAGE)));
    expect(screen.getByText(PACKAGE)).toBeInTheDocument();
    expect((store as any).getState().npmPlugin.packageMeta).toEqual({});
  }, COLD_TEST_TIMEOUT_MS);
});
