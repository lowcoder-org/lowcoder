import { render, screen, within } from "@testing-library/react";
import { trans } from "i18n";
import { setupUser } from "test/user.test.helpers";
import { allShortcutGroups } from "./shortcutConfigs";
import { ShortcutListPopup } from "./shortcutListPopup";

const POPUP_TIMEOUT = 20000;

describe("ShortcutListPopup", () => {
  it(
    "lists every group head and every shortcut name of the configuration",
    () => {
      render(<ShortcutListPopup setShowShortcutList={jest.fn()} />);
      expect(screen.getByText(trans("shortcut.shortcutList"))).toBeInTheDocument();
      allShortcutGroups.forEach((group) => {
        expect(screen.getByText(group.name)).toBeInTheDocument();
        group.shortcuts.forEach((shortcut) => {
          expect(screen.getAllByText(shortcut.name).length).toBeGreaterThan(0);
        });
      });
    },
    POPUP_TIMEOUT
  );

  it(
    "renders the key caps of a shortcut: the Enter key as the return symbol and the delete keys separated by a comma",
    () => {
      const { container } = render(<ShortcutListPopup setShowShortcutList={jest.fn()} />);
      const executeLine = screen.getByText(trans("shortcut.excuteQuery")).closest("div") as HTMLElement;
      expect(executeLine.textContent).toContain("⏎");

      const deleteLine = screen.getByText(trans("shortcut.delete")).closest("div") as HTMLElement;
      expect(deleteLine.textContent).toContain("DEL");
      expect(deleteLine.textContent).toContain(",");
      expect(deleteLine.textContent).toContain("Backspace");

      const escapeLine = screen.getByText(trans("shortcut.deSelect")).closest("div") as HTMLElement;
      expect(escapeLine.textContent).toContain("ESC");

      const moveLine = screen.getByText(trans("shortcut.move")).closest("div") as HTMLElement;
      ["↑", "→", "↓", "←"].forEach((arrow) => expect(moveLine.textContent).toContain(arrow));

      const clickLine = screen.getByText(trans("shortcut.multiSelect")).closest("div") as HTMLElement;
      expect(within(clickLine).getByText(`+ ${trans("shortcut.click")}`)).toBeInTheDocument();
      expect(container.querySelector(".shortcutList")).not.toBeNull();
    },
    POPUP_TIMEOUT
  );

  it(
    "shows the shift symbol for redo and a plus before the arrows of the zoom shortcut",
    () => {
      render(<ShortcutListPopup setShowShortcutList={jest.fn()} />);
      const redoLine = screen.getByText(trans("shortcut.redo")).closest("div") as HTMLElement;
      expect(redoLine.textContent).toContain("⇧");
      const zoomLine = screen.getByText(trans("shortcut.zoom")).closest("div") as HTMLElement;
      expect(zoomLine.textContent).toContain("+ ");
      expect(zoomLine.textContent).toContain("↑");
    },
    POPUP_TIMEOUT
  );

  it(
    "calls setShowShortcutList(false) when the close icon is clicked",
    async () => {
      const setShow = jest.fn();
      const user = setupUser();
      render(<ShortcutListPopup setShowShortcutList={setShow} />);
      const head = screen.getByText(trans("shortcut.shortcutList")) as HTMLElement;
      const closeWrapper = head.querySelector("div") as HTMLElement;
      expect(closeWrapper).not.toBeNull();
      await user.click(closeWrapper);
      expect(setShow).toHaveBeenCalledTimes(1);
      expect(setShow).toHaveBeenCalledWith(false);
    },
    POPUP_TIMEOUT
  );
});
