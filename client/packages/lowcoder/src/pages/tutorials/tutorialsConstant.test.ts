import { Layers } from "constants/Layers";
import {
  defaultJoyrideFloaterProps,
  defaultJoyrideStyles,
  editorBottomClassName,
  editorContentClassName,
  leftCompListClassName,
  tableDataDivClassName,
  tableDragClassName,
} from "./tutorialsConstant";

describe("tutorialsConstant", () => {
  it("names a distinct css class for every tutorial anchor", () => {
    const names = [leftCompListClassName, tableDragClassName, editorContentClassName, tableDataDivClassName, editorBottomClassName];
    expect(new Set(names).size).toBe(names.length);
    names.forEach((name) => expect(name).toMatch(/^joyride-/));
  });

  it("puts the tour overlay at the layer of the tutorials", () => {
    expect(defaultJoyrideStyles.options?.zIndex).toBe(Layers.tutorials);
    expect(defaultJoyrideStyles.options?.arrowColor).toBe("#4965F2");
  });

  it("gives the floater an arrow and no inherited filter", () => {
    expect(defaultJoyrideFloaterProps.styles?.arrow).toEqual({ length: 8, spread: 12 });
    expect(defaultJoyrideFloaterProps.styles?.floater).toEqual({ filter: "unset" });
    expect(defaultJoyrideFloaterProps.content).toBe("");
  });
});
