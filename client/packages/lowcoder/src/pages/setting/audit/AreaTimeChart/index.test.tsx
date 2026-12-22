import { render, screen } from "@testing-library/react";
import { ECHARTS_TEST_ID, latestChart } from "test/auditUsage/auditUsage.test.helpers";
import { AreaTimeChart } from "./index";

jest.mock("echarts-for-react", () => require("test/auditUsage/auditUsage.test.helpers").createEchartsModule());

// COV-DEAD-046: no file imports this component (grep over client/packages: only its own definition). It is still a
// component with behaviour, so what it hands to echarts is asserted here; the chart itself (canvas) is the boundary.

describe("[AreaTimeChart]", () => {
  it("draws the daily API usage as a smooth area line over a time axis", () => {
    render(<AreaTimeChart />);

    expect(screen.getByTestId(ECHARTS_TEST_ID)).toBeInTheDocument();
    const { option } = latestChart();
    expect(option.title.text).toBe("Daily API Usage");
    expect(option.xAxis.type).toBe("time");
    expect(option.series).toHaveLength(1);
    expect(option.series[0]).toMatchObject({ name: "API Usage", type: "line", smooth: true, symbol: "none", areaStyle: {} });
  });

  it("maps every day to a [timestamp, usage] point, first day first", () => {
    render(<AreaTimeChart />);

    const { data } = latestChart().option.series[0];
    expect(data).toHaveLength(14);
    expect(data[0]).toEqual([new Date("2024-12-07").getTime(), 860]);
    expect(data.map((point: number[]) => point[1])).toEqual([860, 13, 0, 83, 58, 0, 138, 439, 11, 0, 485, 907, 91, 0]);
    expect(data[13]).toEqual([new Date("2024-12-20").getTime(), 0]);
    const times = data.map((point: number[]) => point[0]);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it("anchors the tooltip at the x position of the pointer and 10 % from the top", () => {
    render(<AreaTimeChart />);

    const { position } = latestChart().option.tooltip;
    expect(position([120, 45])).toEqual([120, "10%"]);
  });
});
