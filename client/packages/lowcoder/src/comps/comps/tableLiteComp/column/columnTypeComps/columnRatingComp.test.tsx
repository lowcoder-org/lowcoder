import { screen } from "@testing-library/react";
import { trans } from "i18n";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { cellParamsOf, displayValueOf, mountColumn, renderCell } from "../../tableLite.test.helpers";
import { RatingComp } from "./columnRatingComp";

const STAR_COUNT = 5;
const ratingColumn = () => mountColumn({ compType: "rating", comp: { text: "{{currentCell}}" } });
const stars = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLElement>(".ant-rate-star"));
const filledStars = (container: HTMLElement) => container.querySelectorAll(".ant-rate-star-full").length;

describe("rating column view", () => {
  it("draws five stars and fills as many as the rating", () => {
    const { container } = renderCell(ratingColumn(), cellParamsOf(3));
    expect(stars(container)).toHaveLength(STAR_COUNT);
    expect(filledStars(container)).toBe(3);
  });

  it("fills no star for 0, and all five for 5", () => {
    expect(filledStars(renderCell(ratingColumn(), cellParamsOf(0)).container)).toBe(0);
    expect(filledStars(renderCell(ratingColumn(), cellParamsOf(5), {}, "1").container)).toBe(5);
  });

  it("is read-only: a click on a star changes nothing", async () => {
    const user = setupUser();
    const { container } = renderCell(ratingColumn(), cellParamsOf(2));
    await user.click(stars(container)[3].querySelector(".ant-rate-star-second") as HTMLElement);
    expect(filledStars(container)).toBe(2);
  });

  it("puts the raw rating in displayData", () => {
    expect(displayValueOf(ratingColumn(), cellParamsOf(4))).toBe(4);
  });
});

describe("rating column property view", () => {
  it("offers the value", async () => {
    await renderPropertyView(RatingComp, {});
    expect(screen.getAllByText(trans("table.columnValue")).length).toBeGreaterThan(0);
  });
});
