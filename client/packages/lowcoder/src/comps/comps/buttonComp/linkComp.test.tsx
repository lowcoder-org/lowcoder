import { act, fireEvent, screen } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { LinkComp } from "comps/comps/buttonComp/linkComp";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";

jest.mock("copy-to-clipboard");

const LINK_TEXT = "Read more";
const DOUBLE_CLICK_WINDOW_MS = 300;

describe("LinkComp view", () => {
  it("renders the text as a link-type button and fires click", async () => {
    const user = setupUser();
    await renderCompView(LinkComp, { text: LINK_TEXT, onEvent: recordedEvents("click") });

    const link = screen.getByRole("button", { name: LINK_TEXT });
    expect(link).toHaveClass("ant-btn-link");
    await user.click(link);

    expect(firedEvents()).toEqual(["click"]);
  });

  it("draws no label element when there is no text and no icon", async () => {
    await renderCompView(LinkComp, { text: "" });
    expect(screen.getByRole("button").querySelector("span")).toBeNull();
  });

  it("draws an icon wrapper when an icon is set even without text", async () => {
    await renderCompView(LinkComp, { text: "", prefixIcon: "/icon:solid/AngleUp" });
    expect(screen.getByRole("button").querySelector("span > span")).not.toBeNull();
  });

  it("passes a numeric tab index to the button", async () => {
    await renderCompView(LinkComp, { text: LINK_TEXT, tabIndex: 6 });
    expect(screen.getByRole("button")).toHaveAttribute("tabindex", "6");
  });

  it("applies the font family, radius, text transform and decoration of the style", async () => {
    await renderCompView(LinkComp, {
      text: LINK_TEXT,
      style: { fontFamily: "Courier", radius: "7px", textTransform: "uppercase", textDecoration: "underline" },
    });
    expect(screen.getByRole("button")).toHaveStyle({
      fontFamily: "Courier",
      borderRadius: "7px",
      textTransform: "uppercase",
      textDecoration: "underline",
    });
  });

  it("is disabled and fires no click when pressed", async () => {
    jest.useFakeTimers();
    try {
      await renderCompView(LinkComp, { text: LINK_TEXT, disabled: "true", onEvent: recordedEvents("click") });
      expect(screen.getByRole("button")).toBeDisabled();

      fireEvent.click(screen.getByRole("button"));
      act(() => {
        jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
      });

      expect(firedEvents()).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });

  it("applies the text colour of the style", async () => {
    await renderCompView(LinkComp, { text: LINK_TEXT, style: { text: "#445566" } });
    expect(screen.getByRole("button")).toHaveStyle({ color: "#445566" });
  });

  it("migrates old style data (color) to the text colour", async () => {
    await renderCompView(LinkComp, { text: LINK_TEXT, style: { color: "#778899" } });
    expect(screen.getByRole("button")).toHaveStyle({ color: "#778899" });
  });

  it("shows a tabIndex only when it is a number", async () => {
    await renderCompView(LinkComp, { text: LINK_TEXT, tabIndex: 5 });
    expect(screen.getByRole("button")).toHaveAttribute("tabindex", "5");
  });
});

describe("LinkComp model and property view", () => {
  it("exposes its text", async () => {
    const mounted = await mountComp(LinkComp, { text: LINK_TEXT });
    expect(mounted.comp().exposingValues.text).toBe(LINK_TEXT);
    act(() => undefined);
  });

  it.each([
    { mode: "logic" as const, shown: sectionNames.advanced, hidden: sectionNames.style },
    { mode: "layout" as const, shown: sectionNames.style, hidden: sectionNames.advanced },
  ])("shows only the $shown section in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(LinkComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(shown).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).toBeNull();
  });
});
