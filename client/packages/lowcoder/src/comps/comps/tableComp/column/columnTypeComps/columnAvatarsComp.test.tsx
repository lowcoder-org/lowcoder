import copy from "copy-to-clipboard";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { trans } from "i18n";
import { JSONValue } from "util/jsonTypes";
import { cellParamsOf, mountColumn } from "test/tableComp/columnCell.test.helpers";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";
import { ColumnAvatarsComp } from "./columnAvatarsComp";
import { liveDisplayValue, renderLiveCell as renderCell } from "./columnTypeComps.test.helpers";

jest.mock("copy-to-clipboard");

const DOUBLE_CLICK_WINDOW_MS = 300;
const STYLE_FILL = "#112233";
const STYLE_BACKGROUND = "#445566";
const STYLE_FILL_RGB = "rgb(17, 34, 51)";
const STYLE_BACKGROUND_RGB = "rgb(68, 85, 102)";
const ITEM_COLOR = "#aa0000";
const ITEM_COLOR_RGB = "rgb(170, 0, 0)";
const ITEM_BACKGROUND = "#00aa00";
const ITEM_BACKGROUND_RGB = "rgb(0, 170, 0)";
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
const ALIGN_END = "flex-end";

const copyHandler = (value: string, name: string = "click") => [
  { name, handler: { compType: "copyToClipboard", comp: { value } } },
];
const avatar = (label: string, extra: Record<string, unknown> = {}) => ({ label, ...extra });
const avatarList = (avatars: Record<string, unknown>[]) =>
  ({ optionType: "manual", manual: { manual: avatars } }) as unknown as JSONValue;
const avatarsColumn = (comp: Record<string, unknown> = {}) =>
  mountColumn({
    compType: "avatars",
    comp: { style: { fill: STYLE_FILL, background: STYLE_BACKGROUND }, avatars: avatarList([avatar("A")]), ...comp },
  });
const avatarElements = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLElement>(".ant-avatar-group > .ant-avatar, .ant-avatar-group .ant-avatar"))
    .filter((element) => !element.closest(".ant-popover"));
/**
 * An avatar without a source is given `src=""` by the column, and antd draws an `<img>` for it until the image fails. A
 * browser reports that failure for an empty source; jsdom loads nothing and never does, so the test reports it.
 */
const failEmptyImages = (container: HTMLElement) =>
  container.querySelectorAll('img[src=""]').forEach((image) => fireEvent.error(image));
const settledAvatars = (container: HTMLElement) => {
  failEmptyImages(container);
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
    console.log("[columnAvatarsComp] labels", JSON.stringify(labelsOf(container)));
    expect(labelsOf(container)).toEqual(["A", "B", "C"]);
    expect(liveDisplayValue(mounted, params)).toBe("");
    expect(ColumnAvatarsComp.canBeEditable()).toBe(false);
  });

  it("folds the avatars beyond the maximum count into a '+N' avatar", () => {
    const mounted = avatarsColumn({
      maxCount: "2",
      avatars: avatarList([avatar("A"), avatar("B"), avatar("C"), avatar("D")]),
    });
    const { container } = renderCell(mounted, cellParamsOf("x"));
    const labels = labelsOf(container);
    console.log("[columnAvatarsComp] labels with maxCount 2", JSON.stringify(labels));
    expect(labels).toEqual(["A", "B", "+2"]);
  });

  it("sizes the avatars and aligns the group", () => {
    const mounted = avatarsColumn({ avatarSize: "24", alignment: ALIGN_END });
    const { container } = renderCell(mounted, cellParamsOf("x"));
    const first = avatarElements(container)[0];
    expect(first.style.width || getComputedStyle(first).width).toBe("24px");
    const groupContainer = container.querySelector(".ant-avatar-group")!.parentElement as HTMLElement;
    expect(getComputedStyle(groupContainer).justifyContent).toBe(ALIGN_END);
  });

  it("colours the avatars from the style, or from their own colours when they have them", () => {
    const mounted = avatarsColumn({
      autoColor: "false",
      avatars: avatarList([avatar("A"), avatar("B", { color: ITEM_COLOR, backgroundColor: ITEM_BACKGROUND })]),
    });
    const { container } = renderCell(mounted, cellParamsOf("x"));
    const [plain, own] = avatarElements(container);
    expect(plain.style.color).toBe(STYLE_FILL_RGB);
    expect(plain.style.backgroundColor).toBe(STYLE_BACKGROUND_RGB);
    expect(own.style.color).toBe(ITEM_COLOR_RGB);
    expect(own.style.backgroundColor).toBe(ITEM_BACKGROUND_RGB);
  });

  it("keeps white text when the style fill is white", () => {
    const mounted = avatarsColumn({ style: { fill: "#FFFFFF", background: STYLE_BACKGROUND } });
    const { container } = renderCell(mounted, cellParamsOf("x"));
    expect(avatarElements(container)[0].style.color).toBe("rgb(255, 255, 255)");
  });

  it("gives the avatars the colours of the palette in turn, starting again after the last colour", () => {
    const labels = ["A", "B", "C", "D", "E", "F", "G", "H", "I"];
    const mounted = avatarsColumn({
      maxCount: "20",
      avatars: avatarList(labels.map((label) => avatar(label))),
    });
    const { container } = renderCell(mounted, cellParamsOf("x"));
    const colours = avatarElements(container).map((element) => element.style.backgroundColor);
    console.log("[columnAvatarsComp] auto colours", JSON.stringify(colours));
    expect(colours).toEqual([...AUTO_COLORS_RGB, AUTO_COLORS_RGB[0]]);
  });

  it("an own background wins over the auto colour", () => {
    const mounted = avatarsColumn({ avatars: avatarList([avatar("A", { backgroundColor: ITEM_BACKGROUND })]) });
    const { container } = renderCell(mounted, cellParamsOf("x"));
    expect(avatarElements(container)[0].style.backgroundColor).toBe(ITEM_BACKGROUND_RGB);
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
    const { container } = renderCell(mounted, cellParamsOf("x"));
    const [picture, iconOnly, iconAndLabel, nothing] = settledAvatars(container);
    console.log("[columnAvatarsComp] avatar html", avatarElements(container).map((e) => e.innerHTML.slice(0, 100)));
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

  it("runs the avatar's own click handler at once and the group's click event after the double-click window", async () => {
    const user = setupUser({ fakeTimers: true });
    const mounted = avatarsColumn({
      onEvent: recordedEvents("click", "doubleClick"),
      avatars: avatarList([avatar("A", { onEvent: copyHandler("avatar-a") }), avatar("B", { onEvent: copyHandler("avatar-b") })]),
    });
    const { container } = renderCell(mounted, cellParamsOf("x"));

    await user.click(avatarElements(container)[1]);
    expect(firedEvents()).toEqual(["avatar-b"]);
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
    });
    expect(firedEvents()).toEqual(["avatar-b", "click"]);
    expect(copy).toHaveBeenCalledTimes(2);
  });

  it("fires the group's doubleClick event, and no click, for two quick presses", async () => {
    const user = setupUser({ fakeTimers: true });
    const mounted = avatarsColumn({ onEvent: recordedEvents("click", "doubleClick") });
    const { container } = renderCell(mounted, cellParamsOf("x"));
    const first = avatarElements(container)[0];

    await user.click(first);
    await user.click(first);
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS * 2);
    });
    expect(firedEvents()).toEqual(["doubleClick"]);
  });

  it("ignores a press on a torn-down avatar (see renderLiveCell)", async () => {
    const user = setupUser({ fakeTimers: true });
    const mounted = avatarsColumn({
      onEvent: recordedEvents("click"),
      avatars: avatarList([avatar("A", { onEvent: copyHandler("avatar-a") })]),
    });
    const { container } = renderCell(mounted, cellParamsOf("x"), { tornDown: true });

    await user.click(avatarElements(container)[0]);
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
    });
    expect(firedEvents()).toEqual([]);
  });

  it("does not run the avatar's click handler for a press on the '+N' avatar", async () => {
    const user = setupUser({ fakeTimers: true });
    const mounted = avatarsColumn({
      maxCount: "1",
      avatars: avatarList([avatar("A", { onEvent: copyHandler("avatar-a") }), avatar("B", { onEvent: copyHandler("avatar-b") })]),
    });
    const { container } = renderCell(mounted, cellParamsOf("x"));
    const overflow = avatarElements(container)[1];
    expect(overflow.textContent).toBe("+1");
    await user.click(overflow);
    expect(firedEvents()).toEqual([]);
  });
});

describe("avatars column property view", () => {
  const optionsOf = (mounted: { comp: () => { toJsonValue: () => unknown } }) =>
    (mounted.comp().toJsonValue() as any).avatars.manual.manual;

  it("offers the avatar list and the group settings, and adds an avatar", async () => {
    const user = setupUser();
    const { mounted } = await renderPropertyView(ColumnAvatarsComp, { avatars: avatarList([avatar("A")]) });
    [trans("avatarGroup.maxCount"), trans("avatarGroup.avatarSize"), trans("avatarGroup.autoColor"), trans("table.avatarGroupAlignment")].forEach(
      (label) => expect(screen.getByText(label)).toBeInTheDocument()
    );
    expect(optionsOf(mounted)).toHaveLength(1);
    await user.click(screen.getAllByText(trans("addItem"))[0]);
    expect(optionsOf(mounted)).toHaveLength(2);
  });

  it("switches the auto colour off and sets the alignment", async () => {
    const user = setupUser();
    const { mounted, view } = await renderPropertyView(ColumnAvatarsComp, { avatars: avatarList([avatar("A")]) });
    expect((mounted.comp().toJsonValue() as any).autoColor).toBe(true);
    await user.click(screen.getByRole("checkbox"));
    expect((mounted.comp().toJsonValue() as any).autoColor).toBe(false);

    await user.click(within(view.container).getByText("icon-align-right.svg"));
    expect((mounted.comp().toJsonValue() as any).alignment).toBe(ALIGN_END);
  });

  it("edits an avatar in its own panel", async () => {
    const user = setupUser();
    await renderPropertyView(ColumnAvatarsComp, { avatars: avatarList([avatar("Zed")]) });
    await user.click(screen.getByText("Zed"));
    expect(await screen.findByText(trans("avatarComp.src"))).toBeInTheDocument();
    expect(screen.getByText(trans("avatarComp.title"))).toBeInTheDocument();
    expect(screen.getByText(trans("badge.tooltip"))).toBeInTheDocument();
  });
});
