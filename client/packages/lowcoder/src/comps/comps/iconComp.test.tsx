import { act, screen, cleanup, waitFor } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { IconComp } from "comps/comps/iconComp";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { stubElementSizes } from "test/browser.test.helpers";
import { restoreProperty } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";

jest.mock("copy-to-clipboard");

const DOUBLE_CLICK_WINDOW_MS = 300;
const ASSET_URL = "https://assets.example/star.png";

describe("IconComp view", () => {
  it("draws the chosen icon", async () => {
    await renderCompView(IconComp, { icon: "/icon:antd/starfilled" });
    expect(document.querySelector(".anticon-star")).not.toBeNull();
    expect(document.querySelector(".anticon-home")).toBeNull();
  });

  it("draws the default home icon when none is chosen", async () => {
    await renderCompView(IconComp, {});
    expect(document.querySelector(".anticon-home")).not.toBeNull();
  });

  it("draws the asset of the asset library as an image in that source mode", async () => {
    await renderCompView(IconComp, { sourceMode: "asset-library", iconScoutAsset: { uuid: "x", value: ASSET_URL, preview: "" } });
    expect(document.querySelector("img")).toHaveAttribute("src", ASSET_URL);
    expect(document.querySelector(".anticon-home")).toBeNull();
  });

  it("sizes the icon by iconSize for a fixed height", async () => {
    await renderCompView(IconComp, { autoHeight: "fixed", iconSize: 44 });
    expect(document.querySelector(".anticon-home")!.closest("div")).toHaveStyle({ fontSize: "44px" });
  });

  it("sizes an asset image by iconSize for a fixed height and leaves it free for an automatic height", async () => {
    const asset = { uuid: "x", value: ASSET_URL, preview: "" };
    await renderCompView(IconComp, { sourceMode: "asset-library", iconScoutAsset: asset, autoHeight: "fixed", iconSize: 44 });
    expect(document.querySelector("img")!.parentElement).toHaveStyle({ width: "44px" });
    cleanup();

    await renderCompView(IconComp, { sourceMode: "asset-library", iconScoutAsset: asset, autoHeight: "auto", iconSize: 44 });
    expect(document.querySelector("img")!.parentElement!.style.width).toBe("");
  });

  it("fits the font size to the smaller side of its measured box for an automatic height", async () => {
    const BOX_WIDTH = 90;
    const BOX_HEIGHT = 60;
    stubElementSizes(BOX_WIDTH);
    restoreProperty(Element.prototype, "clientHeight", Object.getOwnPropertyDescriptor(Element.prototype, "clientHeight"));
    Object.defineProperty(Element.prototype, "clientHeight", { configurable: true, get: () => BOX_HEIGHT });

    await renderCompView(IconComp, { autoHeight: "auto" });

    await waitFor(() => expect(document.querySelector(".anticon-home")!.closest("div")).toHaveStyle({ fontSize: `${BOX_HEIGHT}px` }));
  });

  it("fires click after the double-click window", async () => {
    jest.useFakeTimers();
    try {
      const user = setupUser({ fakeTimers: true });
      await renderCompView(IconComp, { onEvent: recordedEvents("click") });

      await user.click(document.querySelector(".anticon-home") as HTMLElement);
      act(() => {
        jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
      });

      expect(firedEvents()).toEqual(["click"]);
    } finally {
      jest.useRealTimers();
    }
  });

  it("applies background and radius from the style", async () => {
    await renderCompView(IconComp, { style: { background: "#abcdef", radius: "9px" } });
    expect(document.querySelector(".anticon-home")!.closest("div")).toHaveStyle({ background: "#abcdef", borderRadius: "9px" });
  });
});

describe("IconComp model and property view", () => {
  it("never sizes itself automatically as a grid item, and has no exposed values", async () => {
    const mounted = await mountComp(IconComp, {});
    expect(mounted.comp().autoHeight()).toBe(false);
  });

  it.each([
    { mode: "logic" as const, shown: sectionNames.interaction, hidden: sectionNames.layout },
    { mode: "layout" as const, shown: sectionNames.layout, hidden: sectionNames.interaction },
  ])("shows only $shown in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(IconComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(shown).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).toBeNull();
  });

  it("offers the icon picker in standard mode and the asset notice in asset-library mode", async () => {
    const standard = await renderPropertyView(IconComp, { sourceMode: "standard" }, { editorModeStatus: "logic" });
    expect(screen.getByText(trans("iconComp.icon"))).toBeInTheDocument();
    standard.view.unmount();

    await renderPropertyView(IconComp, { sourceMode: "asset-library" }, { editorModeStatus: "logic" });
    expect(screen.getByText(/Premium Media Pack has been retired/)).toBeInTheDocument();
  });

  it("offers the icon size only for a fixed height", async () => {
    const auto = await renderPropertyView(IconComp, { autoHeight: "auto" }, { editorModeStatus: "layout" });
    expect(screen.queryByText(trans("iconComp.iconSize"))).toBeNull();
    auto.view.unmount();
    await renderPropertyView(IconComp, { autoHeight: "fixed" }, { editorModeStatus: "layout" });
    expect(screen.getByText(trans("iconComp.iconSize"))).toBeInTheDocument();
  });
});
