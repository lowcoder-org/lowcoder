import { render } from "@testing-library/react";
import { ECHARTS_TEST_ID, latestChart } from "test/auditUsage/auditUsage.test.helpers";
import UserAuthStatusChart from "./userAuthStatus";

jest.mock("echarts-for-react", () => require("test/auditUsage/auditUsage.test.helpers").createEchartsModule());

// The pie of anonymous against signed-in views: the slices are derived from `isAnonymous` of every log.

const pieData = () => latestChart().option.series[0].data;

describe("[UserAuthStatusChart]", () => {
  it("counts anonymous and known views as two slices", () => {
    render(<UserAuthStatusChart data={[{ isAnonymous: true }, { isAnonymous: false }, { isAnonymous: false }, { isAnonymous: true }, { isAnonymous: false }]} />);

    expect(pieData()).toEqual([
      { name: "Anonymous", value: 2 },
      { name: "Known", value: 3 },
    ]);
  });

  it("treats a log without the flag as a known user", () => {
    render(<UserAuthStatusChart data={[{}, { isAnonymous: undefined }]} />);

    expect(pieData()).toEqual([{ name: "Known", value: 2 }]);
  });

  it("has a slice only for the kinds that occur", () => {
    render(<UserAuthStatusChart data={[{ isAnonymous: true }]} />);

    expect(pieData()).toEqual([{ name: "Anonymous", value: 1 }]);
  });

  it("has no slice at all without logs", () => {
    render(<UserAuthStatusChart data={[]} />);

    expect(pieData()).toEqual([]);
  });

  it("draws a pie with a title and a legend and recomputes the slices when the logs change", () => {
    const { rerender } = render(<UserAuthStatusChart data={[{ isAnonymous: true }]} />);
    expect(latestChart().option.series[0].type).toBe("pie");
    expect(latestChart().option.title.text).toBe("App Usage Log");
    expect(latestChart().option.legend).toMatchObject({ left: "left", orient: "vertical" });

    rerender(<UserAuthStatusChart data={[{ isAnonymous: false }, { isAnonymous: false }]} />);

    expect(pieData()).toEqual([{ name: "Known", value: 2 }]);
    expect(document.querySelectorAll(`[data-testid="${ECHARTS_TEST_ID}"]`)).toHaveLength(1);
  });
});
