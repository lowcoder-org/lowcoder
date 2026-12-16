import { screen, waitFor, cleanup } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { CarouselComp } from "comps/comps/carouselComp";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";
import { restoreProperty } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents, stubResizeObserverWithSize } from "test/displayComps/displayComps.test.helpers";

jest.mock("copy-to-clipboard");

const IMAGES = ["http://a/1.png", "http://a/2.png", "http://a/3.png"];
const CONTAINER_HEIGHT = 240;
const CHANGE_TIMEOUT_MS = 4000;

beforeEach(() => {
  stubMatchMedia(false);
});

const slides = () => Array.from(document.querySelectorAll(".slick-slide:not(.slick-cloned)")) as HTMLElement[];
/** The element of a slide that shows the image (the innermost div of the slide). */
const slideImage = (slide: HTMLElement) => Array.from(slide.querySelectorAll("div")).at(-1) as HTMLElement;
const dots = () => Array.from(document.querySelectorAll(".slick-dots li")) as HTMLElement[];

describe("CarouselComp view", () => {
  it("draws one slide per image url, showing it as a contained background", async () => {
    await renderCompView(CarouselComp, { data: JSON.stringify(IMAGES) });
    expect(slides()).toHaveLength(IMAGES.length);
    slides().forEach((slide, index) => {
      expect(getComputedStyle(slideImage(slide)).backgroundImage).toBe(`url(${IMAGES[index]})`);
      expect(getComputedStyle(slideImage(slide)).backgroundSize).toBe("contain");
    });
  });

  it("shows two placeholder images by default", async () => {
    await renderCompView(CarouselComp, {});
    expect(slides()).toHaveLength(2);
  });

  it("draws a dot per slide, and none when the dots are off", async () => {
    await renderCompView(CarouselComp, { data: JSON.stringify(IMAGES) });
    expect(dots()).toHaveLength(IMAGES.length);
    cleanup();

    await renderCompView(CarouselComp, { data: JSON.stringify(IMAGES), showDots: false });
    expect(dots()).toHaveLength(0);
  });

  it("puts the dots on the side that dotPosition names", async () => {
    await renderCompView(CarouselComp, { data: JSON.stringify(IMAGES), dotPosition: "top" });
    expect(document.querySelector(".slick-dots-top")).not.toBeNull();
    cleanup();

    await renderCompView(CarouselComp, { data: JSON.stringify(IMAGES) });
    expect(document.querySelector(".slick-dots-bottom")).not.toBeNull();
  });

  it("gives the slides the height of its container once that is measured", async () => {
    const reportSize = stubResizeObserverWithSize();
    restoreProperty(Element.prototype, "clientHeight", Object.getOwnPropertyDescriptor(Element.prototype, "clientHeight"));
    Object.defineProperty(Element.prototype, "clientHeight", { configurable: true, get: () => CONTAINER_HEIGHT });
    await renderCompView(CarouselComp, { data: JSON.stringify(IMAGES) });
    const slideBody = () => slideImage(slides()[0]);
    expect(slideBody()).toHaveStyle({ height: "0px" });

    reportSize({ width: 300, height: CONTAINER_HEIGHT });

    await waitFor(() => expect(slideBody()).toHaveStyle({ height: `${CONTAINER_HEIGHT}px` }));
  });

  it("fires change after the user moves to another slide", async () => {
    const user = setupUser();
    await renderCompView(CarouselComp, { data: JSON.stringify(IMAGES), autoPlay: false, onEvent: recordedEvents("change") });
    expect(firedEvents()).toEqual([]);

    await user.click(dots()[1].querySelector("button")!);

    await waitFor(() => expect(firedEvents()).toEqual(["change"]), { timeout: CHANGE_TIMEOUT_MS });
  });
});

describe("CarouselComp model and property view", () => {
  it("exposes the image list and never grows with its content", async () => {
    const mounted = await mountComp(CarouselComp, { data: JSON.stringify(IMAGES) });
    expect(mounted.comp().exposingValues.data).toEqual(IMAGES);
    expect(mounted.comp().autoHeight()).toBe(false);
  });

  it.each([
    { mode: "logic" as const, shown: sectionNames.interaction, hidden: sectionNames.layout },
    { mode: "layout" as const, shown: sectionNames.layout, hidden: sectionNames.interaction },
  ])("shows $shown and not $hidden in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(CarouselComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(shown).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).toBeNull();
  });

  it("offers the data in the basic section in every mode", async () => {
    await renderPropertyView(CarouselComp, {}, { editorModeStatus: "layout" });
    expect(screen.getByText(trans("data"))).toBeInTheDocument();
  });
});
