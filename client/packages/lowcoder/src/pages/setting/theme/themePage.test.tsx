import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ThemeType } from "api/commonSettingApi";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { THEME_DETAIL } from "constants/routesURL";
import { trans } from "i18n";
import commonSettingsSagas from "redux/sagas/commonSettingsSagas";
import { setupUser } from "test/user.test.helpers";
import {
  destroyStaticModalsAfterTest,
  makeTheme,
  makeUser,
  mergeSlices,
  renderThemePage,
  settingsSlice,
  SETTING_FLOW_TIMEOUT_MS,
  SETTING_TIMEOUT_MS,
  spyHistoryPush,
  stubCommonSettingsServer,
  userSlice,
} from "test/settingTheme/settingTheme.test.helpers";
import ThemePage from "./themePage";

// file-saver writes through the browser's download machinery, which jsdom does not have. The factory reads the variable lazily.
let mockSaveAs: jest.Mock;
jest.mock("file-saver", () => ({ saveAs: (...args: unknown[]) => mockSaveAs(...args) }));

const LIGHT = makeTheme("t-light", "Light");
const DARK = makeTheme("t-dark", "Dark", { canvas: "#000000" });
const ADDED_ELSEWHERE = makeTheme("t-added", "Added elsewhere");
// the create button also carries the text of its icon in the accessible name
const CREATE_BUTTON = new RegExp(`${trans("theme.createTheme")}$`);
const IMPORT_BUTTON = trans("theme.importTheme");
const COPY_SUFFIX = trans("theme.copySuffix");
const IMPORT_SUFFIX = trans("theme.importSuffix");

type Role = "admin" | "member";

function renderPage(
  options: { themes?: ThemeType[]; serverThemes?: ThemeType[] | undefined; defaultTheme?: string | null; role?: Role; refuse?: string[] } = {}
) {
  const themes = options.themes ?? [LIGHT, DARK];
  // what the server answers; it follows the page's list unless a test says the server has none
  const serverThemes = "serverThemes" in options ? options.serverThemes : themes;
  const server = stubCommonSettingsServer({ themeList: serverThemes, defaultTheme: options.defaultTheme ?? null }, options.refuse);
  const historyPush = spyHistoryPush();
  const view = renderThemePage(<ThemePage />, {
    preloadedState: mergeSlices(userSlice(makeUser(options.role ?? "admin")), settingsSlice(themes, options.defaultTheme ?? null)),
    sagas: [commonSettingsSagas],
  });
  return { ...view, server, historyPush };
}

const rowOf = (name: string) => screen.getByText(name).closest("tr") as HTMLElement;
async function chooseMenuItem(user: ReturnType<typeof setupUser>, themeName: string, label: string) {
  await user.click(rowOf(themeName).querySelector(".ant-dropdown-trigger") as HTMLElement);
  await user.click(await screen.findByRole("menuitem", { name: label }));
}
const jsonFile = (content: unknown, name = "brand.json") =>
  new File([typeof content === "string" ? content : JSON.stringify(content)], name, { type: "application/json" });

beforeEach(() => {
  mockSaveAs = jest.fn();
  destroyStaticModalsAfterTest();
});

describe("ThemePage", () => {
  it("lists the themes of the store and marks the default one", () => {
    renderPage({ defaultTheme: DARK.id });
    expect(screen.getByText("Light")).toBeInTheDocument();
    expect(within(rowOf("Dark")).getByText(trans("theme.defaultTip"))).toBeInTheDocument();
  });

  it("enables creating and importing for an admin", () => {
    renderPage();
    expect(screen.getByRole("button", { name: CREATE_BUTTON })).toBeEnabled();
    expect(screen.getByRole("button", { name: IMPORT_BUTTON })).toBeEnabled();
  });

  it("disables creating and importing for a member", () => {
    renderPage({ role: "member" });
    expect(screen.getByRole("button", { name: CREATE_BUTTON })).toBeDisabled();
    expect(screen.getByRole("button", { name: IMPORT_BUTTON })).toBeDisabled();
  });

  it("opens the editor of a theme from its row", async () => {
    const user = setupUser();
    const { historyPush } = renderPage();
    await user.click(screen.getByText("Dark"));
    expect(historyPush).toHaveBeenCalledWith(`${THEME_DETAIL}/${DARK.id}`);
  });

  it("opens the create dialog from the empty list's own link", async () => {
    const user = setupUser();
    renderPage({ themes: [] });
    // two create buttons now: the header's and the empty hint's; the hint's is the link-styled one
    const buttons = screen.getAllByRole("button", { name: CREATE_BUTTON });
    expect(buttons).toHaveLength(2);
    await user.click(buttons[1]);
    expect(await screen.findByPlaceholderText(trans("theme.themeNamePlaceholder"))).toBeInTheDocument();
  }, SETTING_FLOW_TIMEOUT_MS);

  describe("create", () => {
    async function openCreateModal(user: ReturnType<typeof setupUser>) {
      // the header's button; an empty list has a second one in its hint
      await user.click(screen.getAllByRole("button", { name: CREATE_BUTTON })[0]);
      return screen.findByPlaceholderText(trans("theme.themeNamePlaceholder"));
    }

    it("saves the new theme after the fetched list and opens its editor", async () => {
      const user = setupUser();
      // the server has a theme the page's store does not know yet: the new list is built from the fetched one
      const { server, historyPush } = renderPage({ serverThemes: [LIGHT, DARK, ADDED_ELSEWHERE] });
      await user.type(await openCreateModal(user), "Corporate");
      await user.click(screen.getByRole("button", { name: /^ok$/i }));
      await waitFor(() => expect(historyPush).toHaveBeenCalledTimes(1));
      const [put] = server.puts();
      expect(put.key).toBe("themeList");
      expect(put.value.map((theme: ThemeType) => theme.name)).toEqual(["Light", "Dark", "Added elsewhere", "Corporate"]);
      const created = put.value[3] as ThemeType;
      expect(historyPush).toHaveBeenCalledWith(`${THEME_DETAIL}/${created.id}`);
    }, SETTING_FLOW_TIMEOUT_MS);

    it("builds the new theme on top of the template that was selected", async () => {
      const user = setupUser();
      const { server, historyPush } = renderPage();
      await user.type(await openCreateModal(user), "From dark");
      await user.click(screen.getByText("Dark", { selector: ".name" }));
      await user.click(screen.getByRole("button", { name: /^ok$/i }));
      await waitFor(() => expect(historyPush).toHaveBeenCalledTimes(1));
      expect(server.puts()[0].value[2].theme).toEqual(DARK.theme);
    }, SETTING_FLOW_TIMEOUT_MS);

    it("refuses a name that exists, sends nothing and leaves the dialog open", async () => {
      const user = setupUser();
      const { server, messages, historyPush } = renderPage();
      await user.type(await openCreateModal(user), "Light");
      await user.click(screen.getByRole("button", { name: /^ok$/i }));
      expect(messages.error).toHaveBeenCalledWith(trans("theme.checkDuplicateNames"));
      expect(server.api.calls()).toHaveLength(0);
      expect(historyPush).not.toHaveBeenCalled();
      expect(screen.getByPlaceholderText(trans("theme.themeNamePlaceholder"))).toBeInTheDocument();
    }, SETTING_FLOW_TIMEOUT_MS);

    it("stays on the list when the server refuses the new list", async () => {
      const user = setupUser();
      const { server, historyPush, messages } = renderPage({ refuse: ["themeList"] });
      await user.type(await openCreateModal(user), "Corporate");
      await user.click(screen.getByRole("button", { name: /^ok$/i }));
      await waitFor(() => expect(messages.error).toHaveBeenCalledWith("refused themeList"));
      expect(server.puts()).toHaveLength(1);
      expect(historyPush).not.toHaveBeenCalled();
    }, SETTING_FLOW_TIMEOUT_MS);

    it("creates the first theme of an organization whose settings hold no list yet", async () => {
      const user = setupUser();
      const { server, historyPush } = renderPage({ themes: [], serverThemes: undefined });
      await user.type(await openCreateModal(user), "First");
      await user.click(screen.getByRole("button", { name: /^ok$/i }));
      await waitFor(() => expect(historyPush).toHaveBeenCalledTimes(1));
      expect(server.puts()[0].value.map((theme: ThemeType) => theme.name)).toEqual(["First"]);
    }, SETTING_FLOW_TIMEOUT_MS);

    it("closes the dialog on Cancel without sending anything", async () => {
      const user = setupUser();
      const { server } = renderPage();
      await openCreateModal(user);
      await user.click(screen.getByRole("button", { name: /cancel/i }));
      await waitFor(() => expect(screen.queryByPlaceholderText(trans("theme.themeNamePlaceholder"))).not.toBeInTheDocument());
      expect(server.api.calls()).toHaveLength(0);
    }, SETTING_FLOW_TIMEOUT_MS);
  });

  describe("row actions", () => {
    it("sets the default theme, confirms, and refetches the settings", async () => {
      const user = setupUser();
      const { server, messages, store } = renderPage();
      await chooseMenuItem(user, "Dark", trans("theme.setDefaultTheme"));
      await waitFor(() => expect(messages.success).toHaveBeenCalledWith(trans("theme.setSuccessMsg")));
      expect(server.puts()).toEqual([{ key: "defaultTheme", value: DARK.id }]);
      await waitFor(() => expect(server.api.callsTo("get", `/organizations/org-1/common-settings`)).toHaveLength(1));
      await waitFor(() => expect((store.getState() as any).ui.commonSettings.settings.defaultTheme).toBe(DARK.id));
    }, SETTING_FLOW_TIMEOUT_MS);

    it("cancels the default theme by saving null", async () => {
      const user = setupUser();
      const { server, messages } = renderPage({ defaultTheme: LIGHT.id });
      await chooseMenuItem(user, "Light", trans("theme.cancelDefaultTheme"));
      await waitFor(() => expect(messages.success).toHaveBeenCalledWith(trans("theme.cancelSuccessMsg")));
      expect(server.puts()).toEqual([{ key: "defaultTheme", value: null }]);
    }, SETTING_FLOW_TIMEOUT_MS);

    it("deletes a theme by saving the list without it", async () => {
      const user = setupUser();
      const { server, messages } = renderPage();
      await chooseMenuItem(user, "Dark", trans("delete"));
      await waitFor(() => expect(messages.success).toHaveBeenCalledWith(trans("theme.deleteSuccessMsg")));
      expect(server.puts()).toEqual([{ key: "themeList", value: [LIGHT] }]);
    }, SETTING_FLOW_TIMEOUT_MS);

    it("also clears the default when the deleted theme was the default", async () => {
      const user = setupUser();
      const { server } = renderPage({ defaultTheme: DARK.id });
      await chooseMenuItem(user, "Dark", trans("delete"));
      await waitFor(() => expect(server.puts()).toHaveLength(2));
      expect(server.puts()).toEqual([
        { key: "themeList", value: [LIGHT] },
        { key: "defaultTheme", value: null },
      ]);
    }, SETTING_FLOW_TIMEOUT_MS);

    it("renames a theme in the saved list and leaves the others alone", async () => {
      const user = setupUser();
      const { server, messages } = renderPage();
      await chooseMenuItem(user, "Light", trans("rename"));
      const input = await screen.findByRole("textbox");
      fireEvent.change(input, { target: { value: "Brighter" } });
      fireEvent.keyDown(input, { key: "Enter", keyCode: 13 });
      fireEvent.keyUp(input, { key: "Enter", keyCode: 13 });
      await waitFor(() => expect(messages.success).toHaveBeenCalledWith(trans("theme.setSuccessMsg")));
      expect(server.puts()).toEqual([{ key: "themeList", value: [{ ...LIGHT, name: "Brighter" }, DARK] }]);
    }, SETTING_FLOW_TIMEOUT_MS);

    it("exports a theme as <name>.json", async () => {
      const user = setupUser();
      renderPage();
      await chooseMenuItem(user, "Dark", trans("theme.exportTheme"));
      await waitFor(() => expect(mockSaveAs).toHaveBeenCalledTimes(1));
      expect(mockSaveAs.mock.calls[0][1]).toBe("Dark.json");
    }, SETTING_FLOW_TIMEOUT_MS);

    it("keeps the list when a request is refused and reports the server's message", async () => {
      const user = setupUser();
      const { messages, store } = renderPage({ refuse: ["defaultTheme"] });
      await chooseMenuItem(user, "Dark", trans("theme.setDefaultTheme"));
      await waitFor(() => expect(messages.error).toHaveBeenCalledWith("refused defaultTheme"));
      expect(messages.success).not.toHaveBeenCalled();
      expect((store.getState() as any).ui.commonSettings.settings.defaultTheme).toBeNull();
    }, SETTING_FLOW_TIMEOUT_MS);
  });

  describe("deleting the default theme", () => {
    let view: ReturnType<typeof renderPage>;
    const settledSettings = () => (view.store.getState() as any).ui.commonSettings.settings;

    beforeEach(async () => {
      const user = setupUser();
      view = renderPage({ defaultTheme: DARK.id });
      await chooseMenuItem(user, "Dark", trans("delete"));
      // both writes are done once the store holds the list without the theme and no default
      await waitFor(() => {
        expect(settledSettings().themeList).toEqual([LIGHT]);
        expect(settledSettings().defaultTheme).toBeNull();
      });
    }, SETTING_FLOW_TIMEOUT_MS);

    it("saves the list without the theme and clears the default (precondition)", () => {
      expect(view.server.puts()).toEqual(
        expect.arrayContaining([
          { key: "themeList", value: [LIGHT] },
          { key: "defaultTheme", value: null },
        ])
      );
    });

    // COV-DEF-651: deleting the default theme never confirms the deletion (plans/coverage-defects.md)
    it.failing("COV-DEF-651 confirms the deletion like deleting any other theme does", async () => {
      await waitFor(() => expect(view.messages.success).toHaveBeenCalledWith(trans("theme.deleteSuccessMsg")), { timeout: 1500 });
    });
  });

  describe("copy", () => {
    async function copyOf(themes: ThemeType[], source: string) {
      const user = setupUser();
      const view = renderPage({ themes });
      await chooseMenuItem(user, source, trans("theme.copyTheme"));
      await waitFor(() => expect(view.historyPush).toHaveBeenCalledTimes(1));
      const [put] = view.server.puts();
      return { ...view, saved: put.value as ThemeType[] };
    }

    it("saves a copy named '<name> Copy' with the same body and a new id, and opens it", async () => {
      const { saved, historyPush } = await copyOf([LIGHT, DARK], "Light");
      const copy = saved[saved.length - 1];
      expect(copy.name).toBe(`Light${COPY_SUFFIX}`);
      expect(copy.theme).toEqual(LIGHT.theme);
      expect(copy.id).not.toBe(LIGHT.id);
      expect(saved).toHaveLength(3);
      expect(historyPush).toHaveBeenCalledWith(`${THEME_DETAIL}/${copy.id}`);
    }, SETTING_FLOW_TIMEOUT_MS);

    it("numbers the copy when the plain copy name is taken", async () => {
      const taken = makeTheme("t-copy", `Light${COPY_SUFFIX}`);
      const { saved } = await copyOf([LIGHT, taken], "Light");
      expect(saved[saved.length - 1].name).toBe(`Light${COPY_SUFFIX}1`);
    }, SETTING_FLOW_TIMEOUT_MS);

    it("continues after the highest existing copy number", async () => {
      const themes = [LIGHT, makeTheme("c1", `Light${COPY_SUFFIX}1`), makeTheme("c3", `Light${COPY_SUFFIX}3`), makeTheme("c2", `Light${COPY_SUFFIX}2`)];
      const { saved } = await copyOf(themes, "Light");
      expect(saved[saved.length - 1].name).toBe(`Light${COPY_SUFFIX}4`);
    }, SETTING_FLOW_TIMEOUT_MS);
  });

  describe("import", () => {
    async function importFile(file: File, serverThemes?: ThemeType[]) {
      const user = setupUser();
      const view = renderPage(serverThemes ? { serverThemes } : {});
      await user.upload(document.querySelector<HTMLInputElement>('input[type="file"]')!, file);
      return view;
    }

    it("appends the imported theme to the fetched list and confirms", async () => {
      const imported = makeTheme("foreign-id", "Imported brand", { primary: "#ff0000" });
      const { server, messages } = await importFile(jsonFile(imported), [LIGHT, DARK, ADDED_ELSEWHERE]);
      await waitFor(() => expect(messages.success).toHaveBeenCalledWith(trans("theme.importSuccessMsg")));
      const [put] = server.puts();
      expect(put.value.map((theme: ThemeType) => theme.name)).toEqual(["Light", "Dark", "Added elsewhere", "Imported brand"]);
      expect(put.value[3].theme).toEqual(imported.theme);
      // the import gets its own id, it never reuses the one of the file
      expect(put.value[3].id).not.toBe("foreign-id");
    }, SETTING_FLOW_TIMEOUT_MS);

    it("imports into an organization whose settings hold no list yet", async () => {
      const user = setupUser();
      const server = stubCommonSettingsServer({});
      spyHistoryPush();
      const view = renderThemePage(<ThemePage />, {
        preloadedState: mergeSlices(userSlice(makeUser("admin")), settingsSlice(undefined)),
        sagas: [commonSettingsSagas],
      });
      await user.upload(document.querySelector<HTMLInputElement>('input[type="file"]')!, jsonFile(LIGHT));
      await waitFor(() => expect(view.messages.success).toHaveBeenCalledWith(trans("theme.importSuccessMsg")));
      expect(server.puts()[0].value.map((theme: ThemeType) => theme.name)).toEqual(["Light"]);
    }, SETTING_FLOW_TIMEOUT_MS);

    it("renames an import whose name exists", async () => {
      const { server, messages } = await importFile(jsonFile(LIGHT));
      await waitFor(() => expect(messages.success).toHaveBeenCalledWith(trans("theme.importSuccessMsg")));
      expect(server.puts()[0].value[2].name).toBe(`Light${IMPORT_SUFFIX}`);
    }, SETTING_FLOW_TIMEOUT_MS);

    it("names a nameless theme after the file", async () => {
      const nameless = { name: "", theme: LIGHT.theme };
      // `name` is empty but the shape check only needs a string, so the file name is the fallback
      const { server, messages } = await importFile(jsonFile(nameless, "from-file.json"));
      await waitFor(() => expect(messages.success).toHaveBeenCalledWith(trans("theme.importSuccessMsg")));
      expect(server.puts()[0].value[2].name).toBe("from-file");
    }, SETTING_FLOW_TIMEOUT_MS);

    it("reports a file that is not a theme and sends nothing", async () => {
      const { server, messages } = await importFile(jsonFile({ hello: "world" }));
      await waitFor(() =>
        expect(messages.error).toHaveBeenCalledWith(trans("theme.importError", { message: trans("theme.importFormatError") }))
      );
      expect(server.api.calls()).toHaveLength(0);
    }, SETTING_FLOW_TIMEOUT_MS);

    it("reports a file with broken JSON", async () => {
      const { messages } = await importFile(jsonFile("{broken"));
      await waitFor(() =>
        expect(messages.error).toHaveBeenCalledWith(trans("theme.importError", { message: trans("theme.importParseError") }))
      );
    }, SETTING_FLOW_TIMEOUT_MS);
  });

  it("dispatches the fetch with the organization of the signed-in user", async () => {
    const user = setupUser();
    const { actionsOfType } = renderPage();
    await chooseMenuItem(user, "Dark", trans("theme.setDefaultTheme"));
    await waitFor(() => expect(actionsOfType(ReduxActionTypes.FETCH_COMMON_SETTING)).toHaveLength(1));
    expect(actionsOfType(ReduxActionTypes.FETCH_COMMON_SETTING)[0].payload.orgId).toBe("org-1");
  }, SETTING_TIMEOUT_MS);
});
