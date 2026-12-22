import { act, screen, waitFor, cleanup } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { AvatarComp } from "comps/comps/avatar";
import { mountComp, renderPropertyView } from "test/compHarness.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  failEmptyAvatarImages,
  firedEvents,
  recordedEvent,
  recordedEvents,
  renderCompViewInEditor,
} from "test/displayComps/displayComps.test.helpers";

jest.mock("copy-to-clipboard");

// antd's avatar group reads the viewport through `matchMedia` (a browser boundary jsdom lacks)
beforeEach(() => {
  stubMatchMedia(false);
});

const DOUBLE_CLICK_WINDOW_MS = 300;
const BASE = { avatarLabel: "Ada Lovelace", avatarCatption: "ada@example.com" };
const avatar = () => document.querySelector(".ant-avatar") as HTMLElement;
const renderAvatar = (value: object = {}) => renderCompViewInEditor(AvatarComp, { ...BASE, ...value });

describe("AvatarComp view", () => {
  it("shows the label and the caption next to the avatar", async () => {
    await renderAvatar();
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByText("ada@example.com")).toBeInTheDocument();
  });

  it("draws the user icon by default and the title text instead of it when a title is set", async () => {
    await renderAvatar();
    expect(avatar().querySelector("svg, img, .anticon")).not.toBeNull();
    cleanup();

    await renderAvatar({ title: "AL" });
    failEmptyAvatarImages();
    expect(avatar()).toHaveTextContent("AL");
    expect(avatar().querySelector("svg")).toBeNull();
  });

  it("draws the picture when a source is given", async () => {
    await renderAvatar({ src: "https://img.example/ada.png" });
    expect(avatar().querySelector("img")).toHaveAttribute("src", "https://img.example/ada.png");
  });

  it.each([
    { shape: "circle", cls: "ant-avatar-circle" },
    { shape: "square", cls: "ant-avatar-square" },
  ])("uses the $shape shape", async ({ shape, cls }) => {
    await renderAvatar({ shape });
    expect(avatar()).toHaveClass(cls);
  });

  it("sizes the avatar by iconSize", async () => {
    await renderAvatar({ iconSize: 64 });
    expect(avatar()).toHaveStyle({ width: "64px", height: "64px" });
  });

  it.each([
    { labelPosition: "left", direction: "row" },
    { labelPosition: "right", direction: "row-reverse" },
  ])("puts the label on the $labelPosition of the avatar", async ({ labelPosition, direction }) => {
    await renderAvatar({ labelPosition });
    const wrapper = screen.getByText("Ada Lovelace").parentElement!.parentElement as HTMLElement;
    expect(wrapper).toHaveStyle({ flexDirection: direction });
  });

  it("shows the badge count, and caps it at the overflow count", async () => {
    await renderAvatar({ badgeCount: { defaultValue: "7" } });
    expect(document.querySelector(".ant-badge-count")).toHaveTextContent("7");
    cleanup();

    await renderAvatar({ badgeCount: { defaultValue: "120" }, overflowCount: 99 });
    expect(document.querySelector(".ant-badge-count")).toHaveTextContent("99+");
  });

  it("shows a dot instead of a number for the dot badge type", async () => {
    await renderAvatar({ badgeCount: { defaultValue: "3" }, badgeType: "dot" });
    expect(document.querySelector(".ant-badge-dot")).not.toBeNull();
    expect(document.querySelector(".ant-badge-count")).toBeNull();
  });

  it("shows no badge for a zero count unless showZero is on", async () => {
    await renderAvatar({ badgeCount: { defaultValue: "0" } });
    expect(document.querySelector(".ant-badge-count")).toBeNull();
  });

  it("fires click after the double-click window", async () => {
    jest.useFakeTimers();
    try {
      const user = setupUser({ fakeTimers: true });
      await renderAvatar({ onEvent: recordedEvents("click") });

      await user.click(avatar());
      act(() => {
        jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
      });

      expect(firedEvents()).toEqual(["click"]);
    } finally {
      jest.useRealTimers();
    }
  });

  describe("drop-down menu", () => {
    const OPTIONS = {
      optionType: "manual",
      manual: {
        manual: [
          { label: "Profile", onEvent: [recordedEvent("click", "profile")] },
          { label: "Sign out", onEvent: [recordedEvent("click", "sign-out")] },
          { label: "Hidden", hidden: "true" },
        ],
      },
    };

    it("opens on hover when enabled and lists the visible options only", async () => {
      const user = setupUser();
      await renderAvatar({ enableDropdownMenu: true, options: OPTIONS });

      await user.hover(avatar());

      const items = await screen.findAllByRole("menuitem");
      expect(items.map((item) => item.textContent)).toEqual(["Profile", "Sign out"]);
    });

    it("runs the click handler of the option chosen", async () => {
      const user = setupUser();
      await renderAvatar({ enableDropdownMenu: true, options: OPTIONS });

      await user.hover(avatar());
      await user.click(await screen.findByRole("menuitem", { name: "Sign out" }));

      expect(firedEvents()).toEqual(["sign-out"]);
    });

    it("does not open when the menu is not enabled", async () => {
      const user = setupUser();
      await renderAvatar({ enableDropdownMenu: false, options: OPTIONS });

      await user.hover(avatar());

      await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    });
  });
});

describe("AvatarComp model and property view", () => {
  it("exposes the badge count", async () => {
    const mounted = await mountComp(AvatarComp, { badgeCount: { defaultValue: "5" } });
    expect(mounted.comp().exposingValues.badgeCount).toBe(5);
  });

  it("lists every section of the avatar panel", async () => {
    await renderPropertyView(AvatarComp, {});
    [
      sectionNames.basic,
      trans("avatarComp.label"),
      sectionNames.advanced,
      sectionNames.interaction,
      sectionNames.layout,
      sectionNames.style,
      sectionNames.avatarStyle,
      sectionNames.labelStyle,
      sectionNames.captionStyle,
    ].forEach((name) => expect(screen.getAllByText(name).length).toBeGreaterThan(0));
  });

  it("offers the menu options editor only while the drop-down menu is enabled", async () => {
    const off = await renderPropertyView(AvatarComp, { enableDropdownMenu: false });
    const withoutEditor = document.body.textContent!.length;
    off.view.unmount();
    await renderPropertyView(AvatarComp, { enableDropdownMenu: true });
    expect(document.body.textContent!.length).toBeGreaterThan(withoutEditor);
  });

  it("offers the overflow count and size only for the number badge type", async () => {
    const number = await renderPropertyView(AvatarComp, { badgeType: "number" });
    expect(screen.getByText(trans("badge.overflowCount"))).toBeInTheDocument();
    expect(screen.getByText(trans("badge.Size"))).toBeInTheDocument();
    number.view.unmount();

    await renderPropertyView(AvatarComp, { badgeType: "dot" });
    expect(screen.queryByText(trans("badge.overflowCount"))).toBeNull();
    expect(screen.queryByText(trans("badge.Size"))).toBeNull();
  });
});
