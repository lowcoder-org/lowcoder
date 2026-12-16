import {
  calcGridColWidth,
  calcGridItemPosition,
  calcGridItemSizePx,
  calcGridItemWHPx,
  calcPosition,
  calcRowCount,
  calcRowHeight,
  calcWH,
  calcXY,
  clamp,
  DEFAULT_GRID_COLUMNS,
  DEFAULT_POSITION_PARAMS,
  DEFAULT_ROW_COUNT,
  DEFAULT_ROW_HEIGHT,
  genPositionParams,
  isTouchBound,
  PositionParams,
  switchLayoutWH,
} from "./calculateUtils";

const WIDTH = 1200;
const COLS = 12;
// column width = (1200 - 10 * 11 - 2 * 5) / 12 = 90
const PARAMS: PositionParams = {
  margin: [10, 4],
  containerPadding: [5, 3],
  containerWidth: WIDTH,
  cols: COLS,
  rowHeight: 20,
  maxRows: 50,
};
const COL_WIDTH = 90;

describe("defaults", () => {
  it("exposes the documented defaults", () => {
    expect(DEFAULT_GRID_COLUMNS).toBe(24);
    expect(DEFAULT_ROW_HEIGHT).toBe(8);
    expect(DEFAULT_ROW_COUNT).toBe(Infinity);
    expect(DEFAULT_POSITION_PARAMS).toMatchObject({ cols: 24, rowHeight: 8, containerWidth: 0 });
  });
});

describe("calcGridColWidth", () => {
  it("subtracts margins between columns and the container padding on both sides", () => {
    expect(calcGridColWidth(PARAMS)).toBe(COL_WIDTH);
  });
  it("is 0 for the unmeasured default container", () => {
    expect(calcGridColWidth(DEFAULT_POSITION_PARAMS)).toBe(0);
  });
});

describe("isTouchBound", () => {
  it("is true when the item reaches or crosses the last unit", () => {
    expect(isTouchBound(12, 100, 4, 800)).toBe(true); // offset 8 + 4 = 12
    expect(isTouchBound(12, 100, 4, 900)).toBe(true);
    expect(isTouchBound(12, 100, 4, 700)).toBe(false);
  });
});

describe("calcGridItemWHPx", () => {
  it("adds the inner margins between units", () => {
    expect(calcGridItemWHPx(3, 90, 10, false)).toBe(90 * 3 + 2 * 10);
    expect(calcGridItemWHPx(1, 90, 10, true)).toBe(90);
  });
  it("rounds to whole pixels", () => {
    expect(calcGridItemWHPx(2, 10.4, 0, false)).toBe(21);
  });
  it("returns an infinite size unchanged (0 * Infinity would be NaN)", () => {
    expect(calcGridItemWHPx(Infinity, 90, 10, false)).toBe(Infinity);
  });
  it("does not subtract a margin for zero units", () => {
    expect(calcGridItemWHPx(0, 90, 10, false)).toBe(0);
  });
});

describe("calcGridItemPosition and calcGridItemSizePx", () => {
  it("places an item from grid units into pixels", () => {
    expect(calcGridItemPosition(PARAMS, 2, 3, 3, 4)).toEqual({
      left: Math.round((COL_WIDTH + 10) * 2 + 5),
      top: Math.round((20 + 4) * 3 + 3),
      width: 3 * COL_WIDTH + 2 * 10,
      height: 4 * 20 + 3 * 4,
    });
  });
  it("sizes an item without a position", () => {
    expect(calcGridItemSizePx(PARAMS, 1, 1)).toEqual({ width: 90, height: 20 });
  });
  it("sizes an item given top and left the same as without them (bound flags do not change the size)", () => {
    // two columns of 90 px and one margin of 10 px; two rows of 20 px and one margin of 4 px
    expect(calcGridItemSizePx(PARAMS, 2, 2, 1000, 1000)).toEqual({ width: 190, height: 44 });
    expect(calcGridItemSizePx(PARAMS, 2, 2)).toEqual({ width: 190, height: 44 });
  });
});

describe("calcPosition", () => {
  const position = { width: 100, height: 50, top: 7, left: 9 };
  it("uses the grid position when neither resizing nor dragging", () => {
    expect(calcPosition({ position })).toEqual(position);
  });
  it("uses rounded resize size while resizing", () => {
    expect(calcPosition({ position, resizing: { width: 120.6, height: 60.4 } })).toEqual({
      width: 121,
      height: 60,
      top: 7,
      left: 9,
    });
  });
  it("uses the rounded dragging offset while dragging", () => {
    expect(calcPosition({ position, dragging: { top: 11.5, left: 3.4 } })).toEqual({
      width: 100,
      height: 50,
      top: 12,
      left: 3,
    });
  });
});

describe("calcXY", () => {
  it("converts pixels back to grid units, undoing calcGridItemPosition", () => {
    const pos = calcGridItemPosition(PARAMS, 4, 6, 2, 2);
    expect(calcXY(PARAMS, pos.top, pos.left, 2, 2)).toEqual({ x: 4, y: 6 });
  });
  it("clamps to the grid by default", () => {
    expect(calcXY(PARAMS, -500, -500, 2, 2)).toEqual({ x: 0, y: 0 });
    expect(calcXY(PARAMS, 100000, 100000, 2, 2)).toEqual({ x: COLS - 2, y: 50 - 2 });
  });
  it("clamps each axis independently when asked", () => {
    expect(calcXY(PARAMS, -500, -500, 2, 2, { x: false, y: true })).toMatchObject({ y: 0 });
    expect(calcXY(PARAMS, -500, -500, 2, 2, { x: false, y: true }).x).toBeLessThan(0);
    expect(calcXY(PARAMS, -500, -500, 2, 2, { x: true, y: false }).y).toBeLessThan(0);
    expect(calcXY(PARAMS, -500, -500, 2, 2, { x: true, y: false }).x).toBe(0);
  });
});

describe("calcWH", () => {
  it("converts pixels to units, undoing calcGridItemSizePx", () => {
    const { width, height } = calcGridItemSizePx(PARAMS, 3, 5);
    expect(calcWH(PARAMS, width, height)).toEqual({ w: 3, h: 5 });
  });
  it("rounds by default and rounds up with ceil", () => {
    // (width + 10) / 100 = 1.3 for width 120
    expect(calcWH(PARAMS, 120, 20, { w: true, h: true })).toMatchObject({ w: 1 });
    expect(calcWH(PARAMS, 120, 20, { w: true, h: true, ceil: true })).toMatchObject({ w: 2 });
  });
  it("clamps to [1, cols] and [1, maxRows] unless disabled", () => {
    expect(calcWH(PARAMS, 0, 0)).toEqual({ w: 1, h: 1 });
    expect(calcWH(PARAMS, 100000, 100000)).toEqual({ w: COLS, h: 50 });
    const raw = calcWH(PARAMS, 100000, 100000, { w: false, h: false });
    expect(raw.w).toBeGreaterThan(COLS);
    expect(raw.h).toBeGreaterThan(50);
  });
});

describe("clamp", () => {
  it("applies each bound only when given", () => {
    expect(clamp(5, 1, 3)).toBe(3);
    expect(clamp(-5, 1, 3)).toBe(1);
    expect(clamp(2, 1, 3)).toBe(2);
    expect(clamp(5, undefined, 3)).toBe(3);
    expect(clamp(-5, undefined, 3)).toBe(-5);
    expect(clamp(-5, 1)).toBe(1);
    expect(clamp(5, 1)).toBe(5);
    expect(clamp(5)).toBe(5);
  });
  it("treats a bound of 0 as given", () => {
    expect(clamp(-1, 0, 5)).toBe(0);
    expect(clamp(3, undefined, 0)).toBe(0);
  });
});

describe("genPositionParams", () => {
  const props: any = { cols: 12, margin: [3, 4], maxRows: 9, rowHeight: 7, width: 500 };
  it("falls back to the margin for the container padding", () => {
    expect(genPositionParams(props)).toEqual({
      cols: 12,
      margin: [3, 4],
      maxRows: 9,
      rowHeight: 7,
      containerWidth: 500,
      containerPadding: [3, 4],
    });
  });
  it("uses an explicit container padding", () => {
    expect(genPositionParams({ ...props, containerPadding: [1, 2] }).containerPadding).toEqual([1, 2]);
  });
});

describe("switchLayoutWH", () => {
  it("keeps the pixel size when moving between containers of different width", () => {
    const wide = { ...PARAMS };
    const narrow = { ...PARAMS, containerWidth: 600 };
    // 600 wide: (600 - 110 - 10) / 12 = 40
    const out = switchLayoutWH(3, 2, wide, narrow);
    expect(out.w).toBe(Math.round((3 * 90 + 2 * 10 + 10) / (40 + 10)));
    expect(out.w).toBeGreaterThan(3);
    expect(switchLayoutWH(3, 2, wide, wide)).toEqual({ w: 3, h: 2 });
  });
});

describe("row helpers", () => {
  it("calcRowCount floors the number of rows that fit between the paddings", () => {
    expect(calcRowCount(100, 5, 8)).toBe(11);
    expect(calcRowCount(7, 0, 8)).toBe(0);
  });
  it("calcRowHeight divides the inner height by the rows", () => {
    expect(calcRowHeight(100, 5, 9)).toBe(10);
  });
});
