import { act, screen, waitFor, within, cleanup } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { TimeLineComp } from "comps/comps/timelineComp/timelineComp";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";

jest.mock("copy-to-clipboard");

const DOUBLE_CLICK_WINDOW_MS = 300;
const NODES = [
  { title: "Kickoff", subTitle: "project starts", label: "Jan", color: "green", dot: "ClockCircleOutlined", titleColor: "#aa0000" },
  { title: "Release", subTitle: "version one", label: "Jun" },
  { title: "Retro", subTitle: "what we learned", label: "Dec", labelColor: "#00aa00" },
];
const BASE = { value: JSON.stringify(NODES), pending: "" };
const itemTitles = () => Array.from(document.querySelectorAll(".ant-timeline-item b")).map((node) => node.textContent);

describe("TimeLineComp view", () => {
  it("lists the titles, subtitles and labels in the given order", async () => {
    await renderCompView(TimeLineComp, BASE);

    expect(itemTitles()).toEqual(["Kickoff", "Release", "Retro"]);
    expect(screen.getByText("project starts")).toBeInTheDocument();
    expect(screen.getByText("Jun")).toBeInTheDocument();
  });

  it("reverses the order when reverse is on", async () => {
    await renderCompView(TimeLineComp, { ...BASE, reverse: true });
    expect(itemTitles()).toEqual(["Retro", "Release", "Kickoff"]);
  });

  it("shows the pending text as a trailing item, and none for an empty pending text", async () => {
    await renderCompView(TimeLineComp, { ...BASE, pending: "still going" });
    expect(screen.getByText("still going")).toBeInTheDocument();
    cleanup();

    await renderCompView(TimeLineComp, BASE);
    expect(document.querySelectorAll(".ant-timeline-item-pending")).toHaveLength(0);
  });

  it("applies the per-node colours and falls back to the style colours", async () => {
    await renderCompView(TimeLineComp, { ...BASE, style: { titleColor: "#112233", labelColor: "#334455" } });

    expect(screen.getByText("Kickoff").closest("button")).toHaveStyle({ color: "#aa0000" });
    expect(screen.getByText("Release").closest("button")).toHaveStyle({ color: "#112233" });
    expect(screen.getByText("Jan")).toHaveStyle({ color: "#334455" });
    expect(screen.getByText("Dec")).toHaveStyle({ color: "#00aa00" });
  });

  it("loads the antd icon named by dot into the node", async () => {
    await renderCompView(TimeLineComp, BASE);
    await waitFor(() => expect(document.querySelector(".anticon-clock-circle")).not.toBeNull());
  });

  it("ignores an unknown icon name", async () => {
    await renderCompView(TimeLineComp, { value: JSON.stringify([{ title: "A", dot: "NoSuchIconAtAll" }]), pending: "" });
    await waitFor(() => expect(itemTitles()).toEqual(["A"]));
    expect(document.querySelector(".ant-timeline-item-head .anticon")).toBeNull();
  });

  it("records the clicked node and its index, and fires click after the double-click window", async () => {
    jest.useFakeTimers();
    try {
      const user = setupUser({ fakeTimers: true });
      const rendered = await renderCompView(TimeLineComp, { ...BASE, onEvent: recordedEvents("click") });

      await user.click(screen.getByText("Release"));
      act(() => {
        jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
      });
      await rendered.settle();

      const exposed = rendered.comp().exposingValues;
      expect(exposed.clickedIndex).toBe(1);
      expect(exposed.clickedObject).toEqual(NODES[1]);
      expect(firedEvents()).toEqual(["click"]);
    } finally {
      jest.useRealTimers();
    }
  });

  it("fires doubleClick for two quick clicks", async () => {
    jest.useFakeTimers();
    try {
      const user = setupUser({ fakeTimers: true });
      await renderCompView(TimeLineComp, { ...BASE, onEvent: recordedEvents("click", "doubleClick") });

      await user.dblClick(screen.getByText("Retro"));
      act(() => {
        jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
      });

      expect(firedEvents()).toEqual(["doubleClick"]);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("TimeLineComp model and property view", () => {
  it("exposes value, clicked object and index with their defaults", async () => {
    const mounted = await mountComp(TimeLineComp, BASE);
    const exposed = mounted.comp().exposingValues;
    expect(exposed.value).toEqual(NODES);
    expect(exposed.clickedObject).toEqual({ title: "" });
    expect(exposed.clickedIndex).toBe(0);
  });

  it("falls back to an empty list for invalid data", async () => {
    const mounted = await mountComp(TimeLineComp, { value: JSON.stringify([{ subTitle: "no title" }]) });
    expect(mounted.comp().exposingValues.value).toEqual([]);
  });

  it("follows its height mode in autoHeight()", async () => {
    expect((await mountComp(TimeLineComp, { autoHeight: "auto" })).comp().autoHeight()).toBe(true);
    expect((await mountComp(TimeLineComp, { autoHeight: "fixed" })).comp().autoHeight()).toBe(false);
  });

  it.each([
    { mode: "logic" as const, shown: sectionNames.interaction, hidden: sectionNames.layout },
    { mode: "layout" as const, shown: sectionNames.layout, hidden: sectionNames.interaction },
  ])("shows only $shown in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(TimeLineComp, BASE, { editorModeStatus: mode });
    expect(screen.getAllByText(shown).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).toBeNull();
  });

  it("offers the scrollbar switch only for a fixed height", async () => {
    const fixed = await renderPropertyView(TimeLineComp, { autoHeight: "fixed" }, { editorModeStatus: "layout" });
    expect(screen.getByText(trans("prop.showVerticalScrollbar"))).toBeInTheDocument();
    fixed.view.unmount();

    await renderPropertyView(TimeLineComp, { autoHeight: "auto" }, { editorModeStatus: "layout" });
    expect(screen.queryByText(trans("prop.showVerticalScrollbar"))).toBeNull();
    expect(within(document.body).getByText(trans("timeLine.reverse"))).toBeInTheDocument();
  });
});
