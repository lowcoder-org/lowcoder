import { convertTimeLineData } from "comps/comps/timelineComp/timelineUtils";

describe("convertTimeLineData", () => {
  it("turns an empty string and undefined into an empty list", () => {
    expect(convertTimeLineData("")).toEqual([]);
    expect(convertTimeLineData(undefined)).toEqual([]);
  });

  it("returns a valid list with every optional field unchanged", () => {
    const nodes = [
      { title: "Only title" },
      {
        title: "All fields",
        subTitle: "s",
        label: "l",
        color: "red",
        titleColor: "blue",
        subTitleColor: "green",
        labelColor: "pink",
        dot: "ClockCircleOutlined",
      },
    ];
    expect(convertTimeLineData(nodes)).toEqual(nodes);
  });

  it.each([
    { name: "a non-array", data: { title: "x" } },
    { name: "a node that is not an object", data: ["x"] },
    { name: "a node without a title", data: [{ subTitle: "s" }] },
    { name: "a numeric title", data: [{ title: 1 }] },
    ...["subTitle", "label", "color", "titleColor", "subTitleColor", "labelColor", "dot"].map((field) => ({
      name: `a numeric ${field}`,
      data: [{ title: "t", [field]: 5 }],
    })),
  ])("rejects $name", ({ data }) => {
    expect(() => convertTimeLineData(data)).toThrow();
  });
});
