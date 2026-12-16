import { fireEvent, screen } from "@testing-library/react";
import { trans } from "i18n";
import { cellParamsOf } from "test/tableComp/columnCell.test.helpers";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { BadgeStatusComp } from "./columnStatusComp";
import {
  changeOf,
  COLUMN_EDITED_EVENT,
  editableColumn,
  enterEdit,
  liveDisplayValue,
  renderLiveCell,
} from "./columnTypeCells.test.helpers";

const DONE = "Done";
const FAILED = "Failed";
const CANDIDATES = [
  { text: DONE, status: "success" as const },
  { text: FAILED, status: "error" as const },
];
const statusColumn = (comp: Record<string, unknown> = {}) =>
  editableColumn("badgeStatus", { text: "{{currentCell}}", status: "none", ...comp });
const searchInput = () => screen.getByRole("combobox") as HTMLInputElement;
const badgeOf = (container: HTMLElement) => container.querySelector(".ant-badge-status-dot");

describe("status column view", () => {
  it("shows plain text for the status none", () => {
    const { container } = renderLiveCell(statusColumn(), cellParamsOf(DONE));
    expect(container.textContent).toBe(DONE);
    expect(badgeOf(container)).toBeNull();
  });

  it.each(["success", "error", "warning", "processing", "default"])("draws a %s badge with the text", (status) => {
    const { container } = renderLiveCell(statusColumn({ status }), cellParamsOf(DONE));
    console.log("[columnStatusComp] badge classes for", status, badgeOf(container)?.className);
    expect(badgeOf(container)).toHaveClass(`ant-badge-status-${status}`);
    expect(container.textContent).toBe(DONE);
  });

  it("puts the status and the text in displayData", () => {
    expect(liveDisplayValue(statusColumn({ status: "success" }), cellParamsOf(DONE))).toBe(`success ${DONE}`);
  });

  it("leaves out an empty text in displayData", () => {
    expect(liveDisplayValue(statusColumn({ status: "success" }), cellParamsOf(""))).toBe("success");
  });
});

describe("status column editing", () => {
  it("opens a select that shows the current text", async () => {
    const user = setupUser();
    const rendered = renderLiveCell(statusColumn(), cellParamsOf(DONE), {
      cellProps: { editable: true, candidateStatus: CANDIDATES },
    });
    await enterEdit(user, rendered);
    expect(rendered.container.querySelector(".ant-select-selection-item")?.textContent).toBe(DONE);
  });

  it("typing a text of a known status saves the text with that status, and the cell draws its badge", async () => {
    const user = setupUser();
    const mounted = statusColumn();
    const onTableEvent = jest.fn();
    const rendered = renderLiveCell(mounted, cellParamsOf("Pending"), {
      cellProps: { editable: true, candidateStatus: CANDIDATES, onTableEvent },
    });
    await enterEdit(user, rendered);
    await user.type(searchInput(), DONE);
    await user.click(document.body);

    console.log("[columnStatusComp] saved", JSON.stringify(changeOf(mounted)), "events", onTableEvent.mock.calls);
    expect(changeOf(mounted)).toEqual({ value: DONE, status: "success" });
    expect(onTableEvent.mock.calls).toEqual([[COLUMN_EDITED_EVENT]]);
    rendered.rerenderCell();
    expect(badgeOf(rendered.container)).toHaveClass("ant-badge-status-success");
    expect(rendered.container.textContent).toBe(DONE);
  });

  it("typing a text that is no known status saves it with the status none", async () => {
    const user = setupUser();
    const mounted = statusColumn({ status: "error" });
    const rendered = renderLiveCell(mounted, cellParamsOf(DONE), {
      cellProps: { editable: true, candidateStatus: CANDIDATES },
    });
    await enterEdit(user, rendered);
    await user.clear(searchInput());
    await user.type(searchInput(), "Custom");
    await user.click(document.body);
    expect(changeOf(mounted)).toEqual({ value: "Custom", status: "none" });
    rendered.rerenderCell();
    expect(badgeOf(rendered.container)).toBeNull();
    expect(rendered.container.textContent).toBe("Custom");
  });

  it("a candidate of several comma separated texts is known as a whole, and its parts are known with no status", async () => {
    const user = setupUser();
    const candidateStatus = [{ text: "ok,fine", status: "success" as const }];
    const whole = statusColumn();
    const wholeCell = renderLiveCell(whole, cellParamsOf("Pending"), { cellProps: { editable: true, candidateStatus } });
    await enterEdit(user, wholeCell);
    await user.type(searchInput(), "ok,fine");
    await user.click(document.body);
    expect(changeOf(whole)).toEqual({ value: "ok,fine", status: "success" });
    wholeCell.unmount();

    const part = statusColumn();
    const partCell = renderLiveCell(part, cellParamsOf("Pending"), { cellProps: { editable: true, candidateStatus } });
    await enterEdit(user, partCell);
    await user.type(searchInput(), "ok");
    await user.click(document.body);
    expect(changeOf(part)).toEqual({ value: "ok", status: "none" });
  });

  it("choosing an option of the list saves the text of that option, with the status the column knows for that text", async () => {
    const user = setupUser();
    const mounted = statusColumn();
    const rendered = renderLiveCell(mounted, cellParamsOf("Pending"), {
      cellProps: { editable: true, candidateStatus: CANDIDATES },
    });
    await enterEdit(user, rendered);
    await user.click(rendered.container.querySelector(".ant-select-selector") as HTMLElement);
    const options = Array.from(document.body.querySelectorAll<HTMLElement>(".ant-select-item-option"));
    const picked = options[options.length - 1];
    const pickedText = picked.textContent!;
    fireEvent.click(picked);
    await user.click(document.body);

    const known = CANDIDATES.find((candidate) => candidate.text === pickedText);
    console.log("[columnStatusComp] picked", pickedText, "saved", JSON.stringify(changeOf(mounted)));
    expect(changeOf(mounted)).toEqual({ value: pickedText, status: known?.status ?? "none" });
  });

  it("leaving the select untouched is no change and raises no event", async () => {
    const user = setupUser();
    const mounted = statusColumn();
    const onTableEvent = jest.fn();
    const rendered = renderLiveCell(mounted, cellParamsOf(DONE), {
      cellProps: { editable: true, candidateStatus: CANDIDATES, onTableEvent },
    });
    await enterEdit(user, rendered);
    await user.click(document.body);
    expect(changeOf(mounted)).toBeNull();
    expect(onTableEvent).not.toHaveBeenCalled();
  });
});

describe("status column property view", () => {
  it("offers the value and the status", async () => {
    await renderPropertyView(BadgeStatusComp, { text: DONE, status: "success" });
    [trans("table.columnValue"), trans("table.status")].forEach((label) =>
      expect(screen.getAllByText(label).length).toBeGreaterThan(0)
    );
  });
});

describe("status column choices", () => {
  let rendered: ReturnType<typeof renderLiveCell>;
  const optionTexts = () => Array.from(document.body.querySelectorAll(".ant-select-item-option")).map((o) => o.textContent);
  beforeEach(async () => {
    const user = setupUser();
    rendered = renderLiveCell(statusColumn(), cellParamsOf(DONE), {
      cellProps: { editable: true, candidateStatus: CANDIDATES },
    });
    await enterEdit(user, rendered);
    await user.click(rendered.container.querySelector(".ant-select-selector") as HTMLElement);
  });

  it("precondition: the edit dropdown lists some options", () => {
    console.log("[columnStatusComp] options listed:", JSON.stringify(optionTexts()));
    expect(optionTexts().length).toBeGreaterThan(0);
  });

  // COV-DEF-087: the edit dropdown lists the status types instead of the column's candidate statuses (plans/coverage-defects.md)
  it.failing("COV-DEF-087 the edit dropdown offers the statuses found in the column", () => {
    expect(optionTexts()).toEqual(expect.arrayContaining([DONE, FAILED]));
  });
});
