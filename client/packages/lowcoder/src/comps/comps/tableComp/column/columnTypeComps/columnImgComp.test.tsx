import copy from "copy-to-clipboard";
import { fireEvent, screen } from "@testing-library/react";
import { trans } from "i18n";
import { DEFAULT_IMG_URL } from "util/stringUtils";
import { cellParamsOf, mountColumn, renderCell } from "test/tableComp/columnCell.test.helpers";
import { renderLiveCell } from "./columnTypeComps.test.helpers";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";
import { ImageComp } from "./columnImgComp";

jest.mock("copy-to-clipboard");

const SRC = "https://example.test/a.png";
const OTHER_SRC = "https://example.test/b.png";
const SIZE_PX = 64;
const COLUMN_EDITED_EVENT = "columnEdited";
const ROW_KEY = "0";

const imageColumn = (comp: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  mountColumn({ compType: "image", comp: { src: "{{currentCell}}", ...comp } }, extra);
const image = (container: HTMLElement) => container.querySelector("img") as HTMLImageElement;

describe("image column view", () => {
  it("draws the cell value as the image source at the configured width, and exports it as the display value", () => {
    const mounted = imageColumn({ size: String(SIZE_PX) });
    const params = cellParamsOf(SRC);
    const { container } = renderCell(mounted, params);
    console.log("[columnImgComp] img", image(container).outerHTML);
    expect(image(container).getAttribute("src")).toBe(SRC);
    expect(image(container).getAttribute("width")).toBe(String(SIZE_PX));
    expect(mounted.displayValue(params)).toBe(SRC);
  });

  it("falls back to the default image for an empty source", () => {
    const { container } = renderCell(imageColumn(), cellParamsOf(""));
    expect(image(container).getAttribute("src")).toBe(DEFAULT_IMG_URL);
  });

  it("fires the click event when the image is pressed", () => {
    const { container } = renderCell(imageColumn({ onEvent: recordedEvents("click") }), cellParamsOf(SRC));
    fireEvent.click(image(container));
    expect(firedEvents()).toEqual(["click"]);
    expect(copy).toHaveBeenCalledTimes(1);
  });
});

describe("image column editing", () => {
  const editable = { editable: true };

  it("is an editable column type", () => {
    expect(ImageComp.canBeEditable()).toBe(true);
  });

  it("edits the source as text and commits it on Enter, then shows the new image", async () => {
    const user = setupUser();
    const onTableEvent = jest.fn();
    const mounted = imageColumn({}, editable);
    const { container } = renderCell(mounted, cellParamsOf(SRC), {
      cellProps: { editable: true, onTableEvent },
      editing: true,
    });
    const input = screen.getByRole("textbox") as HTMLInputElement;
    expect(input.value).toBe(SRC);

    await user.clear(input);
    await user.type(input, `${OTHER_SRC}{Enter}`);
    expect(mounted.changeSet()).toEqual({ [ROW_KEY]: OTHER_SRC });
    expect(onTableEvent).toHaveBeenCalledWith(COLUMN_EDITED_EVENT);
    expect(container.querySelector("input")).toBeNull();
  });

  it("commits on blur and drops the change when the source is typed back to the original", async () => {
    const user = setupUser();
    const onTableEvent = jest.fn();
    const mounted = imageColumn({}, editable);
    renderCell(mounted, cellParamsOf(SRC), { cellProps: { editable: true, onTableEvent }, editing: true });
    await user.type(screen.getByRole("textbox"), "x{Backspace}");
    await user.tab();
    expect(mounted.changeSet()[ROW_KEY] ?? null).toBeNull();
    expect(onTableEvent).not.toHaveBeenCalled();

    const second = imageColumn({}, editable);
    renderCell(second, cellParamsOf(SRC), { cellProps: { editable: true, onTableEvent }, editing: true });
    await user.type(screen.getByRole("textbox"), "x");
    await user.tab();
    expect(second.changeSet()).toEqual({ [ROW_KEY]: `${SRC}x` });
    expect(onTableEvent).toHaveBeenCalledTimes(1);
  });
});

describe("image column property view", () => {
  it("offers the source, size and click-event controls", async () => {
    const user = setupUser();
    const { mounted } = await renderPropertyView(ImageComp, { src: SRC });
    expect(screen.getByText(trans("table.imageSrc"))).toBeInTheDocument();
    expect(screen.getByText(trans("table.imageSize"))).toBeInTheDocument();
    await user.click(screen.getByText(trans("addItem")));
    expect((mounted.comp().toJsonValue() as any).onEvent).toHaveLength(1);
  });
});

describe("image column after its teardown", () => {
  // The view's and the editor's handlers are guarded by a flag that their effect cleanup clears (see `renderLiveCell`).
  it("does not fire the click event of a torn-down image", () => {
    const { container } = renderLiveCell(imageColumn({ onEvent: recordedEvents("click") }), cellParamsOf(SRC), { tornDown: true });
    fireEvent.click(image(container));
    expect(firedEvents()).toEqual([]);
  });

  it("keeps the typed text out of a torn-down editor", async () => {
    const user = setupUser();
    const onTableEvent = jest.fn();
    const mounted = imageColumn({}, { editable: true });
    renderLiveCell(mounted, cellParamsOf(SRC), { cellProps: { editable: true, onTableEvent }, editing: true, tornDown: true });

    const input = screen.getByRole("textbox") as HTMLInputElement;
    await user.type(input, "x");
    expect(input.value).toBe(SRC);
  });
});
