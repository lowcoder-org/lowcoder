import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { timestampToHumanReadable } from "util/dateTimeUtils";
import { setupUser } from "test/user.test.helpers";
import { makeTheme, renderThemePage, SETTING_TIMEOUT_MS } from "test/settingTheme/settingTheme.test.helpers";
import ThemeList from "./themeList";
import { MENU_TYPE } from "./themeConstant";

const LIGHT = makeTheme("t-light", "Light");
const DARK = makeTheme("t-dark", "Dark", { canvas: "#000000" });
const THEMES = [LIGHT, DARK];

function renderList(props: Partial<React.ComponentProps<typeof ThemeList>> = {}) {
  const clickMenu = jest.fn();
  const createTheme = jest.fn();
  const view = renderThemePage(
    <ThemeList themeList={THEMES} defaultTheme={null} isAdmin clickMenu={clickMenu} createTheme={createTheme} {...props} />
  );
  return { clickMenu, createTheme, spies: view.messages, ...view };
}

const rowOf = (name: string) => screen.getByText(name).closest("tr") as HTMLElement;
/** Opens the "more" dropdown of a row and returns the menu item with `label`. */
async function openMenuItem(user: ReturnType<typeof setupUser>, themeName: string, label: string) {
  await user.click(rowOf(themeName).querySelector(".ant-dropdown-trigger") as HTMLElement);
  return screen.findByRole("menuitem", { name: label });
}

const ENTER_KEY_CODE = 13;
/** antd's inline editor saves on the key-up of Enter that follows a key-down of Enter (it compares the key codes). */
function commitEdit(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
  fireEvent.keyDown(input, { key: "Enter", keyCode: ENTER_KEY_CODE });
  fireEvent.keyUp(input, { key: "Enter", keyCode: ENTER_KEY_CODE });
}

describe("ThemeList", () => {
  it("shows one row per theme with its name and the readable update time", () => {
    renderList();
    expect(screen.getAllByRole("row")).toHaveLength(THEMES.length + 1);
    expect(within(rowOf("Light")).getByText(timestampToHumanReadable(LIGHT.updateTime))).toBeInTheDocument();
    expect(screen.getByText("Dark")).toBeInTheDocument();
  });

  it("marks the default theme with the default tip, and only that one", () => {
    renderList({ defaultTheme: DARK.id });
    expect(within(rowOf("Dark")).getByText(trans("theme.defaultTip"))).toBeInTheDocument();
    expect(within(rowOf("Light")).queryByText(trans("theme.defaultTip"))).not.toBeInTheDocument();
  });

  it.each([[undefined], [null], [[]]])("shows the empty hint for the theme list %p", (themeList) => {
    renderList({ themeList: themeList as any });
    expect(screen.getByText(trans("theme.emptyTheme"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: trans("theme.createTheme") })).toBeEnabled();
  });

  it("calls createTheme from the empty hint for an admin", async () => {
    const user = setupUser();
    const { createTheme } = renderList({ themeList: [] });
    await user.click(screen.getByRole("button", { name: trans("theme.createTheme") }));
    expect(createTheme).toHaveBeenCalledTimes(1);
  });

  it("disables the create link of the empty hint for a non-admin", () => {
    renderList({ themeList: [], isAdmin: false });
    expect(screen.getByRole("button", { name: trans("theme.createTheme") })).toBeDisabled();
  });

  it("gives a non-admin no edit button and no menu", () => {
    renderList({ isAdmin: false });
    expect(screen.queryByRole("button", { name: new RegExp(trans("theme.edit")) })).not.toBeInTheDocument();
    expect(document.querySelector(".ant-dropdown-trigger")).toBeNull();
  });

  it("edits a theme from the edit button of its row", async () => {
    const user = setupUser();
    const { clickMenu } = renderList();
    await user.click(within(rowOf("Dark")).getByRole("button", { name: new RegExp(trans("theme.edit")) }));
    // the click of the button also reaches the row; the row handler reports the same edit
    expect(clickMenu).toHaveBeenCalledWith({ key: MENU_TYPE.EDIT, themeId: DARK.id });
  });

  it("edits a theme when its row is clicked", async () => {
    const user = setupUser();
    const { clickMenu } = renderList();
    await user.click(screen.getByText("Light"));
    expect(clickMenu).toHaveBeenCalledWith({ key: MENU_TYPE.EDIT, themeId: LIGHT.id });
  });

  it("highlights the hovered row and clears it on leave", async () => {
    const user = setupUser();
    renderList();
    await user.hover(rowOf("Dark"));
    expect(rowOf("Dark")).toHaveClass("row-hover");
    expect(rowOf("Light")).not.toHaveClass("row-hover");
    await user.unhover(rowOf("Dark"));
    expect(rowOf("Dark")).not.toHaveClass("row-hover");
  });

  describe("row menu", () => {
    it("offers 'set default' for a theme that is not the default, plus rename, copy, export and delete", async () => {
      const user = setupUser();
      renderList({ defaultTheme: DARK.id });
      await openMenuItem(user, "Light", trans("theme.setDefaultTheme"));
      [trans("rename"), trans("theme.copyTheme"), trans("theme.exportTheme"), trans("delete")].forEach((label) =>
        expect(screen.getByRole("menuitem", { name: label })).toBeInTheDocument()
      );
      expect(screen.queryByRole("menuitem", { name: trans("theme.cancelDefaultTheme") })).not.toBeInTheDocument();
    }, SETTING_TIMEOUT_MS);

    it("offers 'cancel default' for the default theme instead of 'set default'", async () => {
      const user = setupUser();
      renderList({ defaultTheme: DARK.id });
      await openMenuItem(user, "Dark", trans("theme.cancelDefaultTheme"));
      expect(screen.queryByRole("menuitem", { name: trans("theme.setDefaultTheme") })).not.toBeInTheDocument();
    }, SETTING_TIMEOUT_MS);

    it.each([
      ["theme.setDefaultTheme", MENU_TYPE.SET_DEFAULT],
      ["theme.copyTheme", MENU_TYPE.COPY],
      ["theme.exportTheme", MENU_TYPE.EXPORT],
      ["delete", MENU_TYPE.DELETE],
    ])("reports %s as %s for the row's theme, without also opening the editor", async (labelKey, menuType) => {
      const user = setupUser();
      const { clickMenu } = renderList();
      await user.click((await openMenuItem(user, "Light", trans(labelKey as any))));
      expect(clickMenu).toHaveBeenCalledTimes(1);
      expect(clickMenu).toHaveBeenCalledWith({ key: menuType, themeId: LIGHT.id });
    }, SETTING_TIMEOUT_MS);

    it("reports cancel-default for the default theme", async () => {
      const user = setupUser();
      const { clickMenu } = renderList({ defaultTheme: LIGHT.id });
      await user.click(await openMenuItem(user, "Light", trans("theme.cancelDefaultTheme")));
      expect(clickMenu).toHaveBeenCalledWith({ key: MENU_TYPE.CANCEL_DEFAULT, themeId: LIGHT.id });
    }, SETTING_TIMEOUT_MS);
  });

  describe("rename", () => {
    async function startRename(user: ReturnType<typeof setupUser>, name: string) {
      await user.click(await openMenuItem(user, name, trans("rename")));
      return screen.findByRole("textbox");
    }

    it("turns the name into an editor and reports the new name when Enter confirms it", async () => {
      const user = setupUser();
      const { clickMenu } = renderList();
      const input = await startRename(user, "Light");
      commitEdit(input, "Brighter");
      await waitFor(() =>
        expect(clickMenu).toHaveBeenCalledWith({ key: MENU_TYPE.RENAME, themeId: LIGHT.id, name: "Brighter" })
      );
      // renaming did not open the editor
      expect(clickMenu).not.toHaveBeenCalledWith(expect.objectContaining({ key: MENU_TYPE.EDIT }));
    }, SETTING_TIMEOUT_MS);

    it("warns and reports nothing for a blank name", async () => {
      const user = setupUser();
      const { clickMenu, spies } = renderList();
      const input = await startRename(user, "Light");
      commitEdit(input, "   ");
      expect(spies.warning).toHaveBeenCalledWith(trans("home.nameCheckMessage"));
      expect(clickMenu).not.toHaveBeenCalled();
    }, SETTING_TIMEOUT_MS);

    it("refuses a name that another theme already has", async () => {
      const user = setupUser();
      const { clickMenu, spies } = renderList();
      const input = await startRename(user, "Light");
      commitEdit(input, "Dark");
      expect(spies.error).toHaveBeenCalledWith(trans("theme.checkDuplicateNames"));
      expect(clickMenu).not.toHaveBeenCalled();
    }, SETTING_TIMEOUT_MS);

    it("accepts the theme's own current name unchanged", async () => {
      const user = setupUser();
      const { clickMenu, spies } = renderList();
      const input = await startRename(user, "Light");
      commitEdit(input, "Light");
      expect(spies.error).not.toHaveBeenCalled();
      expect(clickMenu).toHaveBeenCalledWith({ key: MENU_TYPE.RENAME, themeId: LIGHT.id, name: "Light" });
    }, SETTING_TIMEOUT_MS);

    it("does not open the editor when the row being renamed is clicked", async () => {
      const user = setupUser();
      const { clickMenu } = renderList();
      const input = await startRename(user, "Light");
      await user.click(input);
      expect(clickMenu).not.toHaveBeenCalledWith(expect.objectContaining({ key: MENU_TYPE.EDIT }));
    }, SETTING_TIMEOUT_MS);
  });
});
