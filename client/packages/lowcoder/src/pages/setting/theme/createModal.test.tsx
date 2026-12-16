import { fireEvent, screen, within, render } from "@testing-library/react";
import { trans } from "i18n";
import { setupUser } from "test/user.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";
import { makeTheme, SETTING_TIMEOUT_MS } from "test/settingTheme/settingTheme.test.helpers";
import CreateModal from "./createModal";
import { themeTemplateList } from "./themeConstant";

const NAME = "Corporate";
const CREATED_ID_PATTERN = /.+/;
const SAVED = [makeTheme("saved-1", "Saved one", { primary: "#111111" }), makeTheme("saved-2", "Saved two", { primary: "#222222" })];

function renderModal(props: Partial<React.ComponentProps<typeof CreateModal>> = {}) {
  stubMatchMedia(false);
  const closeModal = jest.fn();
  const createTheme = jest.fn();
  render(<CreateModal themeList={SAVED} modalVisible closeModal={closeModal} createTheme={createTheme} {...props} />);
  return { closeModal, createTheme };
}

const okButton = () => screen.getByRole("button", { name: /^ok$/i });
const nameInput = () => screen.getByPlaceholderText(trans("theme.themeNamePlaceholder"));

describe("CreateModal", () => {
  it("lists the built-in templates and the saved themes, and disables OK until a name is typed", () => {
    renderModal();
    themeTemplateList.forEach((template) => expect(screen.getByText(template.name, { selector: ".name" })).toBeInTheDocument());
    SAVED.forEach((theme) => expect(screen.getByText(theme.name, { selector: ".name" })).toBeInTheDocument());
    expect(screen.getByText(trans("theme.createdThemeTip"))).toBeInTheDocument();
    expect(okButton()).toBeDisabled();
  });

  it("hides the saved-themes section when there are none", () => {
    renderModal({ themeList: [] });
    expect(screen.queryByText(trans("theme.createdThemeTip"))).not.toBeInTheDocument();
    renderModal({ themeList: undefined });
    expect(screen.queryByText(trans("theme.createdThemeTip"))).not.toBeInTheDocument();
  });

  it("shows the typed length, enables OK and does not flag the input while under the limit", async () => {
    const user = setupUser();
    renderModal();
    await user.type(nameInput(), NAME);
    expect(screen.getByText(String(NAME.length), { selector: ".input-length" })).toBeInTheDocument();
    expect(okButton()).toBeEnabled();
    expect(nameInput().closest(".exceed")).toBeNull();
  });

  it("creates a theme from the first template by default, with the typed name", async () => {
    const user = setupUser();
    const { createTheme } = renderModal();
    await user.type(nameInput(), NAME);
    await user.click(okButton());
    expect(createTheme).toHaveBeenCalledTimes(1);
    const created = createTheme.mock.calls[0][0];
    expect(created).toEqual({
      name: NAME,
      id: expect.stringMatching(CREATED_ID_PATTERN),
      updateTime: expect.any(Number),
      theme: themeTemplateList[0].theme,
    });
  }, SETTING_TIMEOUT_MS);

  it("creates from a selected built-in template", async () => {
    const user = setupUser();
    const { createTheme } = renderModal();
    await user.type(nameInput(), NAME);
    await user.click(screen.getByText(themeTemplateList[1].name, { selector: ".name" }));
    await user.click(okButton());
    expect(createTheme.mock.calls[0][0].theme).toBe(themeTemplateList[1].theme);
  }, SETTING_TIMEOUT_MS);

  it("creates from a selected saved theme, preferring it over a template", async () => {
    const user = setupUser();
    const { createTheme } = renderModal();
    await user.type(nameInput(), NAME);
    await user.click(screen.getByText(SAVED[1].name, { selector: ".name" }));
    await user.click(okButton());
    expect(createTheme.mock.calls[0][0].theme).toBe(SAVED[1].theme);
  }, SETTING_TIMEOUT_MS);

  it("marks only the selected tile", async () => {
    const user = setupUser();
    renderModal();
    await user.click(screen.getByText(SAVED[0].name, { selector: ".name" }));
    const selected = document.querySelectorAll(".selected");
    expect(selected).toHaveLength(1);
    expect(within(selected[0] as HTMLElement).getByText(SAVED[0].name)).toBeInTheDocument();
  });

  it("flags the input as exceeding when a value longer than 25 characters arrives (a paste can bypass maxLength)", () => {
    renderModal();
    const tooLong = "x".repeat(26);
    fireEvent.change(nameInput(), { target: { value: tooLong } });
    const wrapper = nameInput().closest(".exceed");
    expect(wrapper).not.toBeNull();
    fireEvent.change(nameInput(), { target: { value: "short" } });
    expect(nameInput().closest(".exceed")).toBeNull();
  });

  it("closes through closeModal on Cancel", async () => {
    const user = setupUser();
    const { closeModal, createTheme } = renderModal();
    await user.click(screen.getByRole("button", { name: /cancel/i }));
    expect(closeModal).toHaveBeenCalledTimes(1);
    expect(createTheme).not.toHaveBeenCalled();
  });

  it("renders nothing while not visible", () => {
    renderModal({ modalVisible: false });
    expect(screen.queryByPlaceholderText(trans("theme.themeNamePlaceholder"))).not.toBeInTheDocument();
  });
});
