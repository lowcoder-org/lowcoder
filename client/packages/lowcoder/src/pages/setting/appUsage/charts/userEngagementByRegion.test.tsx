import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { stubElementRect } from "test/auditUsage/auditUsage.test.helpers";
import { stubElementSizes } from "test/browser.test.helpers";
import UserEngagementByRegionChart from "./userEngagementByRegion";

// The map of views per city: real pigeon-maps (tiles are plain <img> elements jsdom does not load), real supercluster.
// jsdom has no layout, so the element sizes and rectangles are stubbed; the map reports its bounds from them, and only regions inside the
// bounds are drawn.

const BLUE = "#1976d2";
const YELLOW = "#f9a825";
const ORANGE = "#f57c00";
const RED = "#d32f2f";

const view = (city: string | undefined, latitude?: number, longitude?: number) => ({
  geolocationDataJsonb: {
    ...(city ? { city: { names: { en: city } } } : {}),
    ...(latitude !== undefined ? { location: { latitude, longitude } } : {}),
  },
});
const viewsOf = (count: number, city: string, latitude: number, longitude: number) =>
  Array.from({ length: count }, () => view(city, latitude, longitude));

const markers = () => Array.from(document.querySelectorAll<HTMLElement>(".pigeon-click-block > div[color]"));
const tooltip = () => document.querySelector(".pigeon-overlays")?.textContent ?? "";

/**
 * Renders the chart on a 640 px wide map and waits until the map has reported its bounds, which is when the markers appear:
 * `expectedMarkers` is the number the test expects to see (waiting for a marker is what proves the bounds arrived).
 */
async function renderMap(data: any[], expectedMarkers: number) {
  stubElementSizes(640);
  stubElementRect();
  const rendered = render(<UserEngagementByRegionChart data={data} />);
  await waitFor(() => expect(markers()).toHaveLength(expectedMarkers));
  return rendered;
}

describe("[UserEngagementByRegionChart] markers", () => {
  it("draws one marker per region that is inside the visible map", async () => {
    // the map starts around Scandinavia and central Europe (center 55 N 15 E, zoom 5): Sydney is far outside
    await renderMap([view("Stockholm", 59.33, 18.07), view("Sydney", -33.87, 151.21)], 1);

    act(() => {
      fireEvent.mouseEnter(markers()[0]);
    });
    expect(tooltip()).toContain("Stockholm: ");
    expect(tooltip()).not.toContain("Sydney");
  });

  it("puts logs without a location on the default centre of the map, as one 'Unknown' region", async () => {
    await renderMap([view(undefined), view(undefined), {}], 1);

    act(() => {
      fireEvent.mouseEnter(markers()[0]);
    });
    expect(tooltip()).toMatch(/^Unknown: /);
  });

  it.each([
    [5, BLUE],
    [300, YELLOW],
    [700, ORANGE],
    [1500, RED],
  ])("colours the marker of a region with %i views %s", async (views, color) => {
    await renderMap(viewsOf(views, "Berlin", 52.52, 13.4), 1);

    expect(markers()[0].getAttribute("color")).toBe(color);
  });

  it("makes the marker of a busier region larger, up to a maximum", async () => {
    const sizeFor = async (views: number) => {
      const { unmount } = await renderMap(viewsOf(views, "Berlin", 52.52, 13.4), 1);
      const size = Number(markers()[0].getAttribute("size"));
      unmount();
      return size;
    };

    const small = await sizeFor(2);
    const medium = await sizeFor(80);
    const large = await sizeFor(5000);
    const larger = await sizeFor(50000);
    expect(small).toBeGreaterThanOrEqual(30);
    expect(medium).toBeGreaterThan(small);
    expect(large).toBeGreaterThan(medium);
    expect(large).toBeLessThanOrEqual(60);
    expect(larger).toBe(60);
  });

  it("recomputes the regions when the logs change", async () => {
    const { rerender } = await renderMap([view("Berlin", 52.52, 13.4)], 1);

    rerender(<UserEngagementByRegionChart data={[]} />);
    await waitFor(() => expect(markers()).toHaveLength(0));

    // Berlin and Potsdam are close enough to be merged: one marker that counts the two regions
    rerender(<UserEngagementByRegionChart data={[view("Berlin", 52.52, 13.4), view("Potsdam", 52.39, 13.06)]} />);
    await waitFor(() => expect(markers()).toHaveLength(1));
    expect(markers()[0].textContent).toBe("2");
  });
});

describe("[UserEngagementByRegionChart] tooltip", () => {
  it("shows the region name over the marker while the pointer is on it and hides it afterwards", async () => {
    await renderMap(viewsOf(3, "Berlin", 52.52, 13.4), 1);
    expect(tooltip()).not.toContain("Berlin");

    // fireEvent: user-event refuses to hover an element under pigeon-maps' `pointer-events: none` wrapper
    act(() => {
      fireEvent.mouseEnter(markers()[0]);
    });
    expect(tooltip()).toContain("Berlin: ");

    act(() => {
      fireEvent.mouseLeave(markers()[0]);
    });
    expect(tooltip()).not.toContain("Berlin");
  });

  describe("COV-DEF-606 the count of a region is its number of views", () => {
    const hoverTooltip = async (views: number) => {
      await renderMap(viewsOf(views, "Berlin", 52.52, 13.4), 1);
      act(() => {
        fireEvent.mouseEnter(markers()[0]);
      });
      return tooltip();
    };

    describe("a region with one view", () => {
      let text: string;
      beforeEach(async () => {
        text = await hoverTooltip(1);
      });

      it("names the region with a count in the tooltip (fix-agnostic precondition)", () => {
        expect(text).toMatch(/^Berlin: \d+$/);
      });

      // COV-DEF-606: userEngagementByRegion.tsx starts a region at count 0 and adds from the second view on, so N views show N-1 (plans/coverage-defects.md)
      it.failing("COV-DEF-606 shows 'Berlin: 1'", () => {
        expect(text).toBe("Berlin: 1");
      });
    });

    describe("a region with three views", () => {
      let text: string;
      beforeEach(async () => {
        text = await hoverTooltip(3);
      });

      it("names the region with a count in the tooltip (fix-agnostic precondition)", () => {
        expect(text).toMatch(/^Berlin: \d+$/);
      });

      // COV-DEF-606 (second symptom): the same count is one short for repeated views
      it.failing("COV-DEF-606 shows 'Berlin: 3'", () => {
        expect(text).toBe("Berlin: 3");
      });
    });
  });

  describe("COV-DEF-607 a marker that merges regions describes them", () => {
    let mergedTooltip: string;

    beforeEach(async () => {
      // Berlin and Potsdam are 25 km apart: one cluster at this zoom
      await renderMap([view("Berlin", 52.52, 13.4), view("Potsdam", 52.39, 13.06)], 1);
      act(() => {
        fireEvent.mouseEnter(markers()[0]);
      });
      mergedTooltip = screen.getByText(/:/).textContent ?? "";
    });

    it("draws the two nearby regions as one marker that counts them, with a tooltip (fix-agnostic precondition)", () => {
      expect(markers()).toHaveLength(1);
      expect(markers()[0].textContent).toBe("2");
      expect(mergedTooltip).toContain(": ");
    });

    // COV-DEF-607: userEngagementByRegion.tsx reads id and count from the properties of a supercluster cluster, which has point_count instead: tooltip 'undefined: undefined' (plans/coverage-defects.md)
    it.failing("COV-DEF-607 the tooltip of the merged marker names no 'undefined' and ends in a number", () => {
      expect(mergedTooltip).not.toContain("undefined");
      expect(mergedTooltip).toMatch(/: 2$/); // two regions with one view each
    });
  });
});
