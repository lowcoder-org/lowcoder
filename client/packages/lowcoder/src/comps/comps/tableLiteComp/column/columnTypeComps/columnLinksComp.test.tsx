import copy from "copy-to-clipboard";
import { screen } from "@testing-library/react";
import { trans } from "i18n";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { cellParamsOf, displayValueOf, mountColumn, renderCell } from "../../tableLite.test.helpers";
import { ColumnLinksComp } from "./columnLinksComp";

jest.mock("copy-to-clipboard");

const CLICK_WINDOW_MS = 300;
const copied = () => (copy as unknown as jest.Mock).mock.calls.map((args) => args[0] as string);
const handler = (value: string, name = "click") => [{ name, handler: { compType: "copyToClipboard", comp: { value } } }];
const linksColumn = (options: Record<string, unknown>[]) => mountColumn({ compType: "links", comp: { options: { manual: options } } });
const anchors = (container: HTMLElement) => Array.from(container.querySelectorAll("a")) as HTMLAnchorElement[];

describe("links column view", () => {
  it("shows one link per visible option, in order, and exports an empty display value", () => {
    const mounted = linksColumn([{ label: "Edit" }, { label: "Hidden", hidden: "true" }, { label: "Delete" }]);
    const { container } = renderCell(mounted, cellParamsOf("x"));
    expect(anchors(container).map((a) => a.textContent)).toEqual(["Edit", "Delete"]);
    expect(displayValueOf(mounted, cellParamsOf("x"))).toBe("");
  });

  it("draws the links as a horizontal menu", () => {
    const { container } = renderCell(linksColumn([{ label: "Edit" }]), cellParamsOf("x"));
    expect(container.querySelector(".ant-menu-horizontal")).not.toBeNull();
  });
});

describe("links column events", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("a click on a link runs the handler of its option after the double click window", async () => {
    const user = setupUser({ fakeTimers: true });
    const mounted = linksColumn([{ label: "Edit", onClick: handler("edit") }, { label: "Delete", onClick: handler("delete") }]);
    const { container } = renderCell(mounted, cellParamsOf("x"));
    await user.click(anchors(container)[1]);
    jest.advanceTimersByTime(CLICK_WINDOW_MS);
    expect(copied()).toEqual(["delete"]);
  });

  it("a disabled option cannot be clicked", async () => {
    const user = setupUser({ fakeTimers: true });
    const mounted = linksColumn([{ label: "Edit", disabled: "true", onClick: handler("edit") }]);
    const { container } = renderCell(mounted, cellParamsOf("x"));
    await user.click(anchors(container)[0]);
    jest.advanceTimersByTime(CLICK_WINDOW_MS);
    expect(copied()).toEqual([]);
  });

  it("an old option whose onClick is one handler runs as the click handler", async () => {
    const user = setupUser({ fakeTimers: true });
    const mounted = linksColumn([{ label: "Edit", onClick: { compType: "copyToClipboard", comp: { value: "old" } } }]);
    const { container } = renderCell(mounted, cellParamsOf("x"));
    await user.click(anchors(container)[0]);
    jest.advanceTimersByTime(CLICK_WINDOW_MS);
    expect(copied()).toEqual(["old"]);
  });
});

describe("links column property view", () => {
  it("lists the options", async () => {
    await renderPropertyView(ColumnLinksComp, {});
    expect(screen.getAllByText(trans("table.optionList")).length).toBeGreaterThan(0);
  });
});
