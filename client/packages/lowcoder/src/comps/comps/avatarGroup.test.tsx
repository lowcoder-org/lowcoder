import { act, screen, cleanup } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { AvatarGroupComp } from "comps/comps/avatarGroup";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { failEmptyAvatarImages, firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";
import { JSONObject } from "util/jsonTypes";

jest.mock("copy-to-clipboard");

// antd's avatar group reads the viewport through `matchMedia` (a browser boundary jsdom lacks)
beforeEach(() => {
  stubMatchMedia(false);
});

const DOUBLE_CLICK_WINDOW_MS = 300;
const avatarsOf = (...avatars: JSONObject[]) => ({ optionType: "manual", manual: { manual: avatars } });
const AVATARS = avatarsOf(
  { label: "Ann", Tooltip: "Ann A." },
  { label: "Bob", color: "#112233", backgroundColor: "#445566" },
  { src: "https://img.example/cy.png", label: " " },
  { label: "Dee" },
  { label: "Eve" }
);
const shown = () => {
  failEmptyAvatarImages();
  return shownNow();
};
const shownNow = () => Array.from(document.querySelectorAll(".ant-avatar")).map((node) => node.textContent);

describe("AvatarGroupComp view", () => {
  it("shows at most maxCount avatars and one '+N' avatar for the rest", async () => {
    await renderCompView(AvatarGroupComp, { avatars: AVATARS, maxCount: 3 });
    expect(shown()).toEqual(["Ann", "Bob", "", "+2"]);
  });

  it("shows every avatar when maxCount is large enough", async () => {
    await renderCompView(AvatarGroupComp, { avatars: AVATARS, maxCount: 10 });
    expect(shown()).toEqual(["Ann", "Bob", "", "Dee", "Eve"]);
  });

  it("draws a picture avatar from its source", async () => {
    await renderCompView(AvatarGroupComp, { avatars: AVATARS, maxCount: 10 });
    failEmptyAvatarImages();
    expect(document.querySelectorAll(".ant-avatar img")[0]).toHaveAttribute("src", "https://img.example/cy.png");
  });

  it("sizes the avatars by avatarSize", async () => {
    await renderCompView(AvatarGroupComp, { avatars: avatarsOf({ label: "A" }), avatarSize: 55 });
    expect(document.querySelector(".ant-avatar")).toHaveStyle({ width: "55px", height: "55px" });
  });

  it("gives each avatar an automatic pastel background, but the configured one when auto colour is off or a colour is set", async () => {
    await renderCompView(AvatarGroupComp, { avatars: AVATARS, maxCount: 10 });
    const [ann, bob] = Array.from(document.querySelectorAll<HTMLElement>(".ant-avatar"));
    expect(ann).toHaveStyle({ backgroundColor: "#fde68a" });
    expect(bob).toHaveStyle({ backgroundColor: "#445566", color: "#112233" });
    cleanup();

    await renderCompView(AvatarGroupComp, { avatars: avatarsOf({ label: "A" }), autoColor: false, avatar: { background: "#778899" } });
    expect(document.querySelector(".ant-avatar")).toHaveStyle({ backgroundColor: "#778899" });
  });

  it("shows the tooltip text of an avatar on hover", async () => {
    const user = setupUser();
    await renderCompView(AvatarGroupComp, { avatars: AVATARS, maxCount: 10 });

    failEmptyAvatarImages();
    await user.hover(screen.getByText("Ann"));

    expect(await screen.findByText("Ann A.")).toBeInTheDocument();
  });

  it("records the clicked avatar as currentAvatar and fires click after the double-click window", async () => {
    jest.useFakeTimers();
    try {
      const user = setupUser({ fakeTimers: true });
      const rendered = await renderCompView(AvatarGroupComp, { avatars: AVATARS, maxCount: 10, onEvent: recordedEvents("click") });

      failEmptyAvatarImages();
      await user.click(screen.getByText("Bob"));
      act(() => {
        jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
      });
      await rendered.settle();

      expect(rendered.comp().exposingValues.currentAvatar).toMatchObject({ label: "Bob", color: "#112233" });
      expect(firedEvents()).toEqual(["click"]);
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([
    { alignment: "flex-start" },
    { alignment: "center" },
    { alignment: "flex-end" },
  ])("aligns the group $alignment", async ({ alignment }) => {
    await renderCompView(AvatarGroupComp, { avatars: avatarsOf({ label: "A" }), alignment });
    expect(document.querySelector(".ant-avatar-group")!.parentElement).toHaveStyle({ justifyContent: alignment });
  });
});

describe("AvatarGroupComp model and property view", () => {
  it("has no current avatar before a click", async () => {
    const mounted = await mountComp(AvatarGroupComp, { avatars: AVATARS });
    expect(mounted.comp().exposingValues.currentAvatar).toEqual({});
  });

  it.each([
    { mode: "logic" as const, shown: sectionNames.interaction, hidden: sectionNames.avatarStyle },
    { mode: "layout" as const, shown: sectionNames.avatarStyle, hidden: sectionNames.interaction },
  ])("shows only $shown in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(AvatarGroupComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(shown).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).toBeNull();
  });
});
