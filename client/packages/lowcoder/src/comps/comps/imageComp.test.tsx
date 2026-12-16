import { act, screen, waitFor, cleanup } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { ImageComp } from "comps/comps/imageComp";
import { DEFAULT_IMG_URL } from "util/stringUtils";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { stubElementSizes } from "test/browser.test.helpers";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";

jest.mock("copy-to-clipboard");

const SRC = "https://img.example/photo.png";
const OTHER_SRC = "https://img.example/other.png";
const PREVIEW_SRC = "https://img.example/large.png";
const DOUBLE_CLICK_WINDOW_MS = 300;
const image = () => document.querySelector("img.ant-image-img") as HTMLImageElement;
// the styled container holds the sizing wrapper, which holds antd's `.ant-image` around the <img>
const container = () => image().closest(".ant-image")!.parentElement!.parentElement as HTMLElement;

/** Replaces `window.Image` with a class that records each instance: jsdom never loads an image, so a test plays the load. */
function stubImageLoading() {
  const created: Array<{ src: string; onload?: () => void; onerror?: () => void; naturalWidth: number; naturalHeight: number }> = [];
  restoreProperty(window, "Image", Object.getOwnPropertyDescriptor(window, "Image"));
  class FakeImage {
    src = "";
    onload?: () => void;
    onerror?: () => void;
    naturalWidth = 0;
    naturalHeight = 0;
    constructor() {
      created.push(this);
    }
  }
  Object.defineProperty(window, "Image", { configurable: true, writable: true, value: FakeImage });
  return created;
}

/** antd's image probes its source with `document.createElement("img")`; this records those probes so a test can fail them. */
function recordImageProbes() {
  const probes: HTMLImageElement[] = [];
  const original = document.createElement.bind(document);
  const spy = jest.spyOn(document, "createElement").mockImplementation(((tag: string, options?: ElementCreationOptions) => {
    const element = original(tag, options);
    if (tag === "img") probes.push(element as HTMLImageElement);
    return element;
  }) as typeof document.createElement);
  registerRestorer(() => spy.mockRestore());
  return probes;
}

describe("ImageComp view", () => {
  it("shows the source url without a referrer and not draggable", async () => {
    await renderCompView(ImageComp, { src: { defaultValue: SRC } });
    expect(image()).toHaveAttribute("src", SRC);
    expect(image()).toHaveAttribute("referrerpolicy", "same-origin");
    expect(image()).toHaveAttribute("draggable", "false");
  });

  it("shows the asset of the asset library in that source mode", async () => {
    await renderCompView(ImageComp, {
      sourceMode: "asset-library",
      src: { defaultValue: SRC },
      iconScoutAsset: { uuid: "x", value: OTHER_SRC, preview: "" },
    });
    expect(image()).toHaveAttribute("src", OTHER_SRC);
  });

  it("falls back to the default picture when the image fails to load", async () => {
    const probes = recordImageProbes();
    await renderCompView(ImageComp, { src: { defaultValue: SRC } });

    // antd probes the source with an <img>; the failure of that probe switches the visible <img> to the fallback
    act(() => {
      probes.forEach((probe) => probe.onerror?.(new Event("error")));
    });

    await waitFor(() => expect(image().getAttribute("src")).toBe(DEFAULT_IMG_URL));
  });

  it("fires click after the double-click window, and doubleClick for two quick clicks", async () => {
    jest.useFakeTimers();
    try {
      const user = setupUser({ fakeTimers: true });
      await renderCompView(ImageComp, { src: { defaultValue: SRC }, onEvent: recordedEvents("click", "doubleClick") });

      await user.click(image());
      act(() => {
        jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
      });
      expect(firedEvents()).toEqual(["click"]);

      await user.dblClick(image());
      act(() => {
        jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
      });
      expect(firedEvents()).toEqual(["click", "doubleClick"]);
    } finally {
      jest.useRealTimers();
    }
  });

  it("opens the preview of the preview source on click when preview is supported", async () => {
    const user = setupUser();
    await renderCompView(ImageComp, { src: { defaultValue: SRC }, supportPreview: true, previewSrc: PREVIEW_SRC });

    await user.click(image());

    await waitFor(() => expect(document.querySelector(".ant-image-preview-img")).toHaveAttribute("src", PREVIEW_SRC));
  });

  it("previews the image itself when there is no separate preview source", async () => {
    const user = setupUser();
    await renderCompView(ImageComp, { src: { defaultValue: SRC }, supportPreview: true });

    await user.click(image());

    await waitFor(() => expect(document.querySelector(".ant-image-preview-img")).toHaveAttribute("src", SRC));
  });

  it("offers no preview when preview is not supported", async () => {
    const user = setupUser();
    await renderCompView(ImageComp, { src: { defaultValue: SRC } });
    await user.click(image());
    expect(document.querySelector(".ant-image-preview-img")).toBeNull();
  });

  it("fills its wrapper when the height is automatic", async () => {
    await renderCompView(ImageComp, { src: { defaultValue: SRC }, autoHeight: "auto" });
    expect(image().closest("div[style]")).toHaveStyle({ width: "100%", height: "100%" });
  });

  it.each([
    { placement: "top", alignItems: "flex-start", justifyContent: "center" },
    { placement: "bottom", alignItems: "flex-end", justifyContent: "center" },
    { placement: "left", alignItems: "center", justifyContent: "flex-start" },
    { placement: "right", alignItems: "center", justifyContent: "flex-end" },
  ])("places the picture at the $placement of its box", async ({ placement, alignItems, justifyContent }) => {
    await renderCompView(ImageComp, { src: { defaultValue: SRC }, placement });
    expect(container()).toHaveStyle({ alignItems, justifyContent });
  });

  it("lets the overflow setting through only when overflow is enabled", async () => {
    await renderCompView(ImageComp, { src: { defaultValue: SRC }, enableOverflow: true, overflow: "scroll" });
    expect(container()).toHaveStyle({ overflow: "scroll" });
    cleanup();

    await renderCompView(ImageComp, { src: { defaultValue: SRC }, enableOverflow: false, overflow: "scroll" });
    expect(container()).toHaveStyle({ overflow: "hidden" });
  });

  it("applies the style radius to the picture", async () => {
    await renderCompView(ImageComp, { src: { defaultValue: SRC }, style: { radius: "12px", border: "#102030" } });
    expect(image()).toHaveStyle({ borderRadius: "12px" });
  });

  describe("fitting the picture to a measured container", () => {
    const CONTAINER_WIDTH = 400;
    const CONTAINER_HEIGHT = 100;
    beforeEach(() => {
      stubElementSizes(CONTAINER_WIDTH);
      restoreProperty(Element.prototype, "clientHeight", Object.getOwnPropertyDescriptor(Element.prototype, "clientHeight"));
      Object.defineProperty(Element.prototype, "clientHeight", { configurable: true, get: () => CONTAINER_HEIGHT });
    });

    const loadWith = (images: ReturnType<typeof stubImageLoading>, width: number, height: number) => {
      const loader = images[images.length - 1];
      loader.naturalWidth = width;
      loader.naturalHeight = height;
      act(() => {
        loader.onload?.();
      });
    };

    it("limits the height of a tall picture in a wide container (fixed height)", async () => {
      const images = stubImageLoading();
      await renderCompView(ImageComp, { src: { defaultValue: SRC } });

      loadWith(images, 100, 400);

      await waitFor(() => expect(image().style.height).toBe("100%"));
      expect(image().style.width).toBe("auto");
    });

    it("limits the width of a wide picture in a narrow container", async () => {
      const images = stubImageLoading();
      await renderCompView(ImageComp, { src: { defaultValue: SRC } });

      loadWith(images, 800, 100);

      await waitFor(() => expect(image().style.width).toBe("100%"));
      expect(image().style.height).toBe("auto");
    });

    it("leaves the size alone for an automatic height", async () => {
      const images = stubImageLoading();
      await renderCompView(ImageComp, { src: { defaultValue: SRC }, autoHeight: "auto" });

      loadWith(images, 100, 400);

      expect(image().style.height).toBe("");
    });

    it("loads the replacement picture if the source cannot be loaded", async () => {
      const images = stubImageLoading();
      await renderCompView(ImageComp, { src: { defaultValue: SRC } });
      expect(images[images.length - 1].src).toBe(SRC);

      act(() => {
        images[images.length - 1].onerror?.();
      });

      expect(images[images.length - 1].src).toBe(DEFAULT_IMG_URL);
    });
  });
});

describe("ImageComp model and property view", () => {
  it("exposes its source and follows its height mode", async () => {
    const fixed = await mountComp(ImageComp, { src: { defaultValue: SRC } });
    expect(fixed.comp().exposingValues.src).toBe(SRC);
    expect(fixed.comp().autoHeight()).toBe(false);
    expect((await mountComp(ImageComp, { autoHeight: "auto" })).comp().autoHeight()).toBe(true);
  });

  it.each([
    { mode: "logic" as const, shown: sectionNames.interaction, hidden: sectionNames.layout },
    { mode: "layout" as const, shown: sectionNames.layout, hidden: sectionNames.interaction },
  ])("shows only $shown in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(ImageComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(shown).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).toBeNull();
  });

  it("offers the url field in the standard source mode and the asset notice in the asset-library mode", async () => {
    const standard = await renderPropertyView(ImageComp, { sourceMode: "standard" }, { editorModeStatus: "logic" });
    expect(screen.getByText(trans("image.src"))).toBeInTheDocument();
    standard.view.unmount();

    await renderPropertyView(ImageComp, { sourceMode: "asset-library" }, { editorModeStatus: "logic" });
    expect(screen.queryByText(trans("image.src"))).toBeNull();
  });

  it("offers the preview source only when preview is supported", async () => {
    const off = await renderPropertyView(ImageComp, { supportPreview: false }, { editorModeStatus: "logic" });
    expect(screen.queryByText(trans("image.previewSrc"))).toBeNull();
    off.view.unmount();
    await renderPropertyView(ImageComp, { supportPreview: true }, { editorModeStatus: "logic" });
    expect(screen.getByText(trans("image.previewSrc"))).toBeInTheDocument();
  });

  it("offers placement and overflow options step by step in the layout panel", async () => {
    const auto = await renderPropertyView(ImageComp, { autoHeight: "auto" }, { editorModeStatus: "layout" });
    expect(screen.queryByText(trans("image.placement"))).toBeNull();
    auto.view.unmount();

    const fixed = await renderPropertyView(ImageComp, { autoHeight: "fixed", enableOverflow: false }, { editorModeStatus: "layout" });
    expect(screen.getByText(trans("image.placement"))).toBeInTheDocument();
    expect(screen.getByText(trans("image.enableOverflow"))).toBeInTheDocument();
    expect(screen.queryByText(trans("image.overflow"))).toBeNull();
    fixed.view.unmount();

    await renderPropertyView(ImageComp, { autoHeight: "fixed", enableOverflow: true }, { editorModeStatus: "layout" });
    [trans("image.overflow"), trans("image.positionX"), trans("image.positionY"), trans("image.aspectRatio")].forEach((label) =>
      expect(screen.getByText(label)).toBeInTheDocument()
    );
  });
});
