import { createEvent, fireEvent, screen, waitFor } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { RatingComp } from "comps/comps/ratingComp";
import { mountAppRoot, mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { stubElementSizes } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";

jest.mock("copy-to-clipboard");

const stars = () => Array.from(document.querySelectorAll(".ant-rate-star")) as HTMLElement[];
const filledCount = () => document.querySelectorAll(".ant-rate-star-full").length;
const halfCount = () => document.querySelectorAll(".ant-rate-star-half").length;
const firstHalf = (star: HTMLElement) => star.querySelector(".ant-rate-star-first") as HTMLElement;
const secondHalf = (star: HTMLElement) => star.querySelector(".ant-rate-star-second") as HTMLElement;

describe("RatingComp view", () => {
  it("draws five stars by default, none filled", async () => {
    await renderCompView(RatingComp, {});
    expect(stars()).toHaveLength(5);
    expect(filledCount()).toBe(0);
  });

  it("draws as many stars as max", async () => {
    await renderCompView(RatingComp, { max: "8" });
    expect(stars()).toHaveLength(8);
  });

  it("fills the stars of the value state", async () => {
    const rendered = await renderCompView(RatingComp, { value: { defaultValue: "3" } });
    await rendered.settle();
    expect(rendered.comp().exposingValues.value).toBe(3);
    expect(filledCount()).toBe(3);
  });

  it("follows the default value set in the property panel when it lives in an app", async () => {
    const app = await mountAppRoot({
      ui: {
        items: { r1: { compType: "rating", name: "rating1", comp: { defaultValue: "3" } } },
        layout: { r1: { i: "r1", x: 0, y: 0, w: 6, h: 5 } },
      },
      hooks: [],
    });
    const rating = app.root().children.ui.getAllCompItems()["r1"].children.comp as any;
    expect(rating.children.value.getView().value).toBe(3);
  });

  it("sets the value to the clicked star and fires change once", async () => {
    const user = setupUser();
    const rendered = await renderCompView(RatingComp, { onEvent: recordedEvents("change") });

    await user.click(secondHalf(stars()[3]));
    await rendered.settle();

    expect(rendered.comp().exposingValues.value).toBe(4);
    expect(filledCount()).toBe(4);
    await waitFor(() => expect(firedEvents()).toEqual(["change"]));
  });

  /** A click at horizontal page position `pageX` (the stars are 32px wide and start at 0, see `stubElementSizes`). */
  const clickStarAt = (star: HTMLElement, pageX: number) => {
    const event = createEvent.click(star);
    Object.defineProperty(event, "pageX", { value: pageX });
    fireEvent(star, event);
  };

  it("selects a half star when the click lands in the left half of the star and allowHalf is on", async () => {
    stubElementSizes(32);
    const rendered = await renderCompView(RatingComp, { allowHalf: true });

    clickStarAt(firstHalf(stars()[2]), 8);
    await rendered.settle();

    expect(rendered.comp().exposingValues.value).toBe(2.5);
    expect(halfCount()).toBe(1);
  });

  it("selects the whole star when the click lands in the right half, even with allowHalf on", async () => {
    stubElementSizes(32);
    const rendered = await renderCompView(RatingComp, { allowHalf: true });

    clickStarAt(secondHalf(stars()[2]), 24);
    await rendered.settle();

    expect(rendered.comp().exposingValues.value).toBe(3);
    expect(halfCount()).toBe(0);
  });

  it("rounds a click on the first half up to the whole star when allowHalf is off", async () => {
    const user = setupUser();
    const rendered = await renderCompView(RatingComp, {});

    await user.click(firstHalf(stars()[2]));
    await rendered.settle();

    expect(rendered.comp().exposingValues.value).toBe(3);
  });

  it("does not react to a click when disabled", async () => {
    const user = setupUser();
    const rendered = await renderCompView(RatingComp, { disabled: "true", onEvent: recordedEvents("change") });

    await user.click(secondHalf(stars()[3]));

    expect(rendered.comp().exposingValues.value).toBe(0);
    expect(firedEvents()).toEqual([]);
  });

  it("numbers the tab indices of the stars from the given tab index", async () => {
    await renderCompView(RatingComp, { tabIndex: 10, max: "3" });
    await waitFor(() => expect(stars().map((star) => star.getAttribute("tabindex"))).toEqual(["10", "11", "12"]));
  });

  it("colours an empty star with the unchecked colour of the style", async () => {
    await renderCompView(RatingComp, { inputFieldStyle: { checked: "#ff0000", unchecked: "#00ff00" } });
    expect(firstHalf(stars()[3])).toHaveStyle({ color: "#00ff00" });
  });

  it("takes the old 'unChecked' style name as 'unchecked'", async () => {
    await renderCompView(RatingComp, { inputFieldStyle: { label: "x", checked: "#123456", unChecked: "#654321" } });
    expect(firstHalf(stars()[3])).toHaveStyle({ color: "#654321" });
  });

  it("draws the label", async () => {
    await renderCompView(RatingComp, { label: { text: "Quality" } });
    expect(screen.getByText("Quality")).toBeInTheDocument();
  });
});

describe("RatingComp model and property view", () => {
  it("exposes value, max and the common values", async () => {
    const mounted = await mountComp(RatingComp, { max: "7", value: { defaultValue: "2" } });
    const exposed = mounted.comp().exposingValues;
    expect(exposed.max).toBe(7);
    expect(exposed.value).toBe(2);
    expect(exposed.hidden).toBe(false);
    expect(exposed.disabled).toBe(false);
  });

  it.each([
    { mode: "logic" as const, shown: sectionNames.interaction, hidden: sectionNames.style },
    { mode: "layout" as const, shown: sectionNames.style, hidden: sectionNames.interaction },
  ])("shows only $shown in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(RatingComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(shown).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).toBeNull();
  });

  it("offers the half-star option in the advanced section of the logic panel", async () => {
    await renderPropertyView(RatingComp, {}, { editorModeStatus: "logic" });
    expect(screen.getByText(trans("rating.allowHalf"))).toBeInTheDocument();
  });
});
