import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { evalAndReduce } from "comps/utils";
import { DATE_TIME_FORMAT } from "util/dateTimeUtils";
import { DateTimeComp } from "./columnDateTimeComp";

const build = (value: Record<string, unknown>) => evalAndReduce(new DateTimeComp({ value } as any)) as any;
const cellText = (comp: any) =>
  render(
    <MemoryRouter>
      <>{comp.getView()({})}</>
    </MemoryRouter>
  ).container.textContent;
const MOMENT = "2024-03-05 14:07:09";

describe("date time column type", () => {
  it("shows the value in the default date time format", () => {
    expect(cellText(build({ text: MOMENT }))).toBe(MOMENT);
    expect(DATE_TIME_FORMAT).toBe("YYYY-MM-DD HH:mm:ss");
  });

  it("shows the value in the configured format, in the cell and in displayData", () => {
    const comp = build({ text: MOMENT, format: "DD/MM/YYYY HH:mm" });
    expect(cellText(comp)).toBe("05/03/2024 14:07");
    expect(comp.getDisplayValue()).toBe("05/03/2024 14:07");
  });

  it("shows nothing for a value that is not a date", () => {
    const comp = build({ text: "someday" });
    expect(cellText(comp)).toBe("");
    expect(comp.getDisplayValue()).toBe("");
  });

  it("formats a timestamp given in milliseconds", () => {
    const text = String(new Date(2024, 2, 5, 14, 7, 9).getTime());
    expect(build({ text }).getDisplayValue()).toBe(MOMENT);
  });
});
