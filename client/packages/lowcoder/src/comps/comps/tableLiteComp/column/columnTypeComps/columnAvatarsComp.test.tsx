import copy from "copy-to-clipboard";
import { fireEvent, screen } from "@testing-library/react";
import { trans } from "i18n";
import { JSONValue } from "util/jsonTypes";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { cellParamsOf, displayValueOf, mountColumn, renderCell } from "../../tableLite.test.helpers";
import { ColumnAvatarsComp } from "./columnAvatarsComp";

jest.mock("copy-to-clipboard");

const CLICK_WINDOW_MS = 300;
const STYLE_FILL = "#112233";
const STYLE_BACKGROUND = "#445566";
const ITEM_COLOR = "#aa0000";
const ITEM_BACKGROUND = "#00aa00";
// the palette of auto colours, in the order of the avatars (columnAvatarsComp.tsx MacaroneList)
const AUTO_COLORS_RGB = [
  "rgb(253, 230, 138)",
  "rgb(238, 207, 243)",
  "rgb(167, 243, 208)",
  "rgb(191, 219, 254)",
  "rgb(191, 219, 254)",
  "rgb(199, 210, 254)",
  "rgb(254, 202, 202)",
  "rgb(252, 214, 187)",
];
const ICON_SRC = "/icon:solid/AngleUp";
const PICTURE_SRC = "https://example.test/face.png";
const TOOLTIP = "Account owner";

const copied = () => (copy as unknown as jest.Mock).mock.calls.map((args) => args[0] as string);
const copyHandler = (value: string, name: string = "click") => [{ name, handler: { compType: "copyToClipboard", comp: { value } } }];
const avatar = (label: string, extra: Record<string, unknown> = {}) => ({ label, ...extra });
const avatarList = (avatars: Record<string, unknown>[]) => ({ optionType: "manual", manual: { manual: avatars } }) as unknown as JSONValue;
const avatarsColumn = (comp: Record<string, unknown> = {}) =>
  mountColumn({
    compType: "avatars",
    comp: { style: { fill: STYLE_FILL, background: STYLE_BACKGROUND }, avatars: avatarList([avatar("A")]), ...comp },
  });
const avatarElements = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLElement>(".ant-avatar-group .ant-avatar")).filter((element) => !element.closest(".ant-popover"));
/** An avatar without a source is drawn with `src=""`; a browser reports the failed image, jsdom does not. */
const settledAvatars = (container: HTMLElement) => {
  container.querySelectorAll('img[src=""]').forEach((image) => fireEvent.error(image));
  return avatarElements(container);
};
const labelsOf = (container: HTMLElement) => settledAvatars(container).map((element) => element.textContent);

describe("avatars column view", () => {
  beforeEach(() => {
    stubMatchMedia(false);
  });

  it("draws one avatar per entry with its label, and exports an empty display value", () => {
    const mounted = avatarsColumn({ avatars: avatarList([avatar("A"), avatar("B"), avatar("C")]) });
    const params = cellParamsOf("ignored");
    const { container } = renderCell(mounted, params);
    expect(labelsOf(container)).toEqual(["A", "B", "C"]);
    expect(displayValueOf(mounted, params)).toBe("");
  });

  it("folds the avatars beyond the maximum count into a '+N' avatar", () => {
    const mounted = avatarsColumn({ maxCount: "2", avatars: avatarList([avatar("A"), avatar("B"), avatar("C"), avatar("D")]) });
    expect(labelsOf(renderCell(mounted, cellParamsOf("x")).container)).toEqual(["A", "B", "+2"]);
  });

  it("sizes the avatars and aligns the group", () => {
    const { container } = renderCell(avatarsColumn({ avatarSize: "24", alignment: "flex-end" }), cellParamsOf("x"));
    const first = avatarElements(container)[0];
    expect(first.style.width || getComputedStyle(first).width).toBe("24px");
    expect(getComputedStyle(container.querySelector(".ant-avatar-group")!.parentElement as HTMLElement).justifyContent).toBe("flex-end");
  });

  it("colours the avatars from the style, or from their own colours when they have them", () => {
    const mounted = avatarsColumn({
      autoColor: "false",
      avatars: avatarList([avatar("A"), avatar("B", { color: ITEM_COLOR, backgroundColor: ITEM_BACKGROUND })]),
    });
    const [plain, own] = avatarElements(renderCell(mounted, cellParamsOf("x")).container);
    expect(plain.style.color).toBe("rgb(17, 34, 51)");
    expect(plain.style.backgroundColor).toBe("rgb(68, 85, 102)");
    expect(own.style.color).toBe("rgb(170, 0, 0)");
    expect(own.style.backgroundColor).toBe("rgb(0, 170, 0)");
  });

  it("keeps white text when the style fill is white", () => {
    const mounted = avatarsColumn({ style: { fill: "#FFFFFF", background: STYLE_BACKGROUND } });
    expect(avatarElements(renderCell(mounted, cellParamsOf("x")).container)[0].style.color).toBe("rgb(255, 255, 255)");
  });

  it("gives the avatars the colours of the palette in turn, starting again after the last colour", () => {
    const labels = ["A", "B", "C", "D", "E", "F", "G", "H", "I"];
    const mounted = avatarsColumn({ maxCount: "20", avatars: avatarList(labels.map((label) => avatar(label))) });
    const colours = avatarElements(renderCell(mounted, cellParamsOf("x")).container).map((element) => element.style.backgroundColor);
    expect(colours).toEqual([...AUTO_COLORS_RGB, AUTO_COLORS_RGB[0]]);
  });

  it("an own background wins over the auto colour", () => {
    const mounted = avatarsColumn({ avatars: avatarList([avatar("A", { backgroundColor: ITEM_BACKGROUND })]) });
    expect(avatarElements(renderCell(mounted, cellParamsOf("x")).container)[0].style.backgroundColor).toBe("rgb(0, 170, 0)");
  });

  it("draws a picture when there is a source, and an icon only when the avatar has no label", () => {
    const mounted = avatarsColumn({
      maxCount: "10",
      avatars: avatarList([
        avatar("", { src: PICTURE_SRC }),
        avatar("", { AvatarIcon: ICON_SRC }),
        avatar("L", { AvatarIcon: ICON_SRC }),
        avatar("", { AvatarIcon: "" }),
      ]),
    });
    const [picture, iconOnly, iconAndLabel, nothing] = settledAvatars(renderCell(mounted, cellParamsOf("x")).container);
    expect(picture.querySelector("img")?.getAttribute("src")).toBe(PICTURE_SRC);
    expect(iconOnly.querySelector("img")?.getAttribute("src")).toBe(ICON_SRC);
    expect(iconOnly.textContent).toBe("");
    expect(iconAndLabel.textContent).toBe("L");
    expect(iconAndLabel.querySelector("img")).toBeNull();
    expect(nothing.textContent).toBe("");
    expect(nothing.querySelector("img")).toBeNull();
  });

  it("shows the tooltip of an avatar on hover", async () => {
    const user = setupUser();
    const mounted = avatarsColumn({ avatars: avatarList([avatar("A", { Tooltip: TOOLTIP })]) });
    const { container } = renderCell(mounted, cellParamsOf("x"));
    await user.hover(avatarElements(container)[0]);
    expect(await screen.findByText(TOOLTIP)).toBeInTheDocument();
  });
});

describe("avatars column events", () => {
  beforeEach(() => {
    stubMatchMedia(false);
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("runs the avatar's own click handler at once and the group's click event after the double click window", async () => {
    const user = setupUser({ fakeTimers: true });
    const mounted = avatarsColumn({
      onEvent: copyHandler("group"),
      avatars: avatarList([avatar("A", { onEvent: copyHandler("own") }), avatar("B")]),
    });
    const { container } = renderCell(mounted, cellParamsOf("x"));
    await user.click(avatarElements(container)[0]);
    expect(copied()).toEqual(["own"]);
    jest.advanceTimersByTime(CLICK_WINDOW_MS);
    expect(copied()).toEqual(["own", "group"]);
    await user.click(avatarElements(container)[1]);
    jest.advanceTimersByTime(CLICK_WINDOW_MS);
    expect(copied()).toEqual(["own", "group", "group"]);
  });

  it("fires the group's doubleClick event, and no click, for two quick presses", async () => {
    const user = setupUser({ fakeTimers: true });
    const mounted = avatarsColumn({ onEvent: [...copyHandler("click"), ...copyHandler("double", "doubleClick")] });
    const { container } = renderCell(mounted, cellParamsOf("x"));
    await user.dblClick(avatarElements(container)[0]);
    jest.advanceTimersByTime(CLICK_WINDOW_MS);
    expect(copied()).toEqual(["double"]);
  });
});

describe("avatars column property view", () => {
  it("offers the avatar list and the group settings", async () => {
    stubMatchMedia(false);
    await renderPropertyView(ColumnAvatarsComp, {});
    [trans("avatarGroup.maxCount"), trans("avatarGroup.avatarSize"), trans("avatarGroup.autoColor"), trans("table.avatarGroupAlignment")].forEach((label) =>
      expect(screen.getAllByText(label).length).toBeGreaterThan(0)
    );
  });
});
