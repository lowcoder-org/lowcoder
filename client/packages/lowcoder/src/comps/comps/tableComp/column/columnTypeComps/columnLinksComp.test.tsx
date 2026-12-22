import copy from "copy-to-clipboard";
import { act, screen } from "@testing-library/react";
import { trans } from "i18n";
import { cellParamsOf, mountColumn } from "test/tableComp/columnCell.test.helpers";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";
import { ColumnLinksComp } from "./columnLinksComp";
import { liveDisplayValue, renderLiveCell as renderCell } from "./columnTypeComps.test.helpers";

jest.mock("copy-to-clipboard");

const DOUBLE_CLICK_WINDOW_MS = 300;
const FIRST = "Docs";
const SECOND = "Changelog";
const HIDDEN = "Secret";
const DISABLED = "Archived";

const linksColumn = (options: Record<string, unknown>[]) =>
  mountColumn({ compType: "links", comp: { options: { manual: options } } });

describe("links column view", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("draws one link per option and leaves out the hidden ones", () => {
    const mounted = linksColumn([{ label: FIRST }, { label: HIDDEN, hidden: "true" }, { label: SECOND }]);
    const { container } = renderCell(mounted, cellParamsOf(null));
    const links = Array.from(container.querySelectorAll("a")).map((a) => a.textContent);
    console.log("[columnLinksComp] links", JSON.stringify(links));
    expect(links).toEqual([FIRST, SECOND]);
  });

  it("has no display value of its own: a links cell exports an empty string", () => {
    const mounted = linksColumn([{ label: FIRST }]);
    expect(liveDisplayValue(mounted, cellParamsOf("anything"))).toBe("");
    expect(ColumnLinksComp.canBeEditable()).toBe(false);
  });

  it("fires the click event of the link that was pressed, not that of its neighbours", async () => {
    const user = setupUser({ fakeTimers: true });
    const mounted = linksColumn([
      { label: FIRST, onClick: recordedEvents("click") },
      { label: SECOND, onClick: [{ name: "click", handler: { compType: "copyToClipboard", comp: { value: "second" } } }] },
    ]);
    renderCell(mounted, cellParamsOf(null));

    await user.click(screen.getByText(SECOND));
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
    });
    expect(firedEvents()).toEqual(["second"]);
    expect(copy).toHaveBeenCalledTimes(1);
  });

  it("does not react to a press on a disabled link", async () => {
    const user = setupUser({ fakeTimers: true });
    const mounted = linksColumn([{ label: DISABLED, disabled: "true", onClick: recordedEvents("click") }]);
    renderCell(mounted, cellParamsOf(null));

    await user.click(screen.getByText(DISABLED));
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
    });
    expect(firedEvents()).toEqual([]);
  });

  it("migrates the old single-handler onClick of a stored option into a click event", async () => {
    const user = setupUser({ fakeTimers: true });
    const oldHandler = { compType: "copyToClipboard", comp: { value: "old-option-click" } };
    const mounted = linksColumn([{ label: FIRST, onClick: oldHandler }]);
    renderCell(mounted, cellParamsOf(null));

    await user.click(screen.getByText(FIRST));
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
    });
    expect(firedEvents()).toEqual(["old-option-click"]);
  });
});

describe("links column property view", () => {
  it("edits an option in its own panel", async () => {
    const user = setupUser();
    await renderPropertyView(ColumnLinksComp, { options: { manual: [{ label: FIRST }] } });
    await user.click(screen.getByText(FIRST));
    expect(await screen.findByText(trans("label"))).toBeInTheDocument();
    expect(screen.getByText(trans("prop.hide"))).toBeInTheDocument();
    expect(screen.getByText(trans("prop.disabled"))).toBeInTheDocument();
    expect(screen.getByText(trans("eventHandler.eventHandlers"))).toBeInTheDocument();
  });

  it("lists the options and adds a new one under the translated option label", async () => {
    const user = setupUser();
    const { mounted } = await renderPropertyView(ColumnLinksComp, { options: { manual: [{ label: FIRST }] } });
    expect(screen.getByText(trans("table.optionList"))).toBeInTheDocument();
    expect(screen.getByText(FIRST)).toBeInTheDocument();

    await user.click(screen.getByText(trans("addItem")));
    const options = (mounted.comp().toJsonValue() as any).options.manual;
    console.log("[columnLinksComp] options after add", JSON.stringify(options));
    expect(options).toHaveLength(2);
    expect(options[0].label).toBe(FIRST);
    expect(options[1].label).toContain(trans("table.option"));
  });
});
