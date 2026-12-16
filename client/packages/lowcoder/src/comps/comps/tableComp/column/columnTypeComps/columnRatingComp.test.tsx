import { screen } from "@testing-library/react";
import { trans } from "i18n";
import { cellParamsOf } from "test/tableComp/columnCell.test.helpers";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { RatingComp } from "./columnRatingComp";
import {
  changeOf,
  COLUMN_EDITED_EVENT,
  editableColumn,
  enterEdit,
  liveDisplayValue,
  renderLiveCell,
} from "./columnTypeCells.test.helpers";

const STAR_COUNT = 5;
const ratingColumn = () => editableColumn("rating", { text: "{{currentCell}}" });
const stars = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLElement>(".ant-rate-star"));
const filledStars = (container: HTMLElement) => container.querySelectorAll(".ant-rate-star-full").length;
const clickTarget = (star: HTMLElement) => star.querySelector<HTMLElement>(".ant-rate-star-second")!;

describe("rating column view", () => {
  it("draws five stars and fills as many as the rating", () => {
    const { container } = renderLiveCell(ratingColumn(), cellParamsOf(3));
    console.log("[columnRatingComp] stars", stars(container).length, "filled", filledStars(container));
    expect(stars(container)).toHaveLength(STAR_COUNT);
    expect(filledStars(container)).toBe(3);
  });

  it("fills no star for 0, and all five for 5", () => {
    expect(filledStars(renderLiveCell(ratingColumn(), cellParamsOf(0)).container)).toBe(0);
    expect(filledStars(renderLiveCell(ratingColumn(), cellParamsOf(5)).container)).toBe(5);
  });

  it("the view is read-only: a click on a star changes nothing", async () => {
    const user = setupUser();
    const mounted = ratingColumn();
    const { container } = renderLiveCell(mounted, cellParamsOf(2));
    await user.click(clickTarget(stars(container)[3]));
    expect(filledStars(container)).toBe(2);
    expect(changeOf(mounted)).toBeNull();
  });

  it("puts the raw rating in displayData", () => {
    expect(liveDisplayValue(ratingColumn(), cellParamsOf(4))).toBe(4);
  });
});

describe("rating column editing", () => {
  it("opens stars filled to the current rating", async () => {
    const user = setupUser();
    const rendered = renderLiveCell(ratingColumn(), cellParamsOf(2), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    expect(stars(rendered.container)).toHaveLength(STAR_COUNT);
    expect(filledStars(rendered.container)).toBe(2);
  });

  it("clicking a star selects it, and leaving the cell saves it and raises columnEdited once", async () => {
    const user = setupUser();
    const mounted = ratingColumn();
    const onTableEvent = jest.fn();
    const rendered = renderLiveCell(mounted, cellParamsOf(2), { cellProps: { editable: true, onTableEvent } });
    await enterEdit(user, rendered);
    await user.click(clickTarget(stars(rendered.container)[3]));
    expect(filledStars(rendered.container)).toBe(4);
    expect(changeOf(mounted)).toBeNull();
    await user.click(document.body);

    console.log("[columnRatingComp] saved", changeOf(mounted), "events", onTableEvent.mock.calls);
    expect(changeOf(mounted)).toBe(4);
    expect(onTableEvent.mock.calls).toEqual([[COLUMN_EDITED_EVENT]]);
    rendered.rerenderCell();
    expect(filledStars(rendered.container)).toBe(4);
  });

  it("Enter on the stars saves the rating", async () => {
    const user = setupUser();
    const mounted = ratingColumn();
    const rendered = renderLiveCell(mounted, cellParamsOf(2), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    await user.click(clickTarget(stars(rendered.container)[0]));
    await user.keyboard("{Enter}");
    expect(changeOf(mounted)).toBe(1);
    // the editor is gone: what is left is the read-only view
    expect(rendered.container.querySelector(".ant-rate-disabled")).not.toBeNull();
  });

  it("other keys do not save", async () => {
    const user = setupUser();
    const mounted = ratingColumn();
    const rendered = renderLiveCell(mounted, cellParamsOf(2), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    await user.click(clickTarget(stars(rendered.container)[4]));
    await user.keyboard("a");
    expect(changeOf(mounted)).toBeNull();
    expect(rendered.container.querySelector(".ant-rate-disabled")).toBeNull();
  });

  it("clicking the selected star again clears the rating to 0", async () => {
    const user = setupUser();
    const mounted = ratingColumn();
    const rendered = renderLiveCell(mounted, cellParamsOf(3), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    await user.click(clickTarget(stars(rendered.container)[2]));
    await user.click(document.body);
    expect(changeOf(mounted)).toBe(0);
  });

  it("leaving the stars untouched is no change and raises no event", async () => {
    const user = setupUser();
    const mounted = ratingColumn();
    const onTableEvent = jest.fn();
    const rendered = renderLiveCell(mounted, cellParamsOf(2), { cellProps: { editable: true, onTableEvent } });
    await enterEdit(user, rendered);
    await user.click(document.body);
    expect(changeOf(mounted)).toBeNull();
    expect(onTableEvent).not.toHaveBeenCalled();
  });

  it("moving focus between the stars does not end the edit", async () => {
    const user = setupUser();
    const mounted = ratingColumn();
    const rendered = renderLiveCell(mounted, cellParamsOf(2), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    await user.click(clickTarget(stars(rendered.container)[1]));
    await user.click(clickTarget(stars(rendered.container)[2]));
    expect(rendered.container.querySelector(".ant-rate-disabled")).toBeNull();
    expect(filledStars(rendered.container)).toBe(3);
    expect(changeOf(mounted)).toBeNull();
  });
});

describe("rating column property view", () => {
  it("offers only the column value", async () => {
    await renderPropertyView(RatingComp, { text: "3" });
    expect(screen.getAllByText(trans("table.columnValue")).length).toBeGreaterThan(0);
    expect(screen.queryByText(trans("table.showValue"))).toBeNull();
  });
});
