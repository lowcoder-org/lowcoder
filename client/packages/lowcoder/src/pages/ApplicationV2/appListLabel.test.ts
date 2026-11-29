import { appListLabel, compareAppListLabels, isPlainAppTitle } from "./appListLabel";

/** What an app list shows for an app, and how it orders what it shows. */
describe("isPlainAppTitle", () => {
  test.each(["Sales", " Sales ", "{a}", "{{a"])("%j is a plain title", (title) => {
    expect(isPlainAppTitle(title)).toBe(true);
  });

  test.each(["", "   ", undefined, "{{a}}", "x {{a}} y", "{{ }}", "{{\na\n}}"])("%j is no plain title", (title) => {
    expect(isPlainAppTitle(title)).toBe(false);
  });
});

describe("appListLabel", () => {
  test("shows a plain title, without surrounding spaces", () => {
    expect(appListLabel({ name: "internal", title: "Sales" })).toBe("Sales");
    expect(appListLabel({ name: "internal", title: " Sales " })).toBe("Sales");
  });

  test.each([undefined, "", "   ", '{{"Runtime title"}}'])("falls back to the name for the title %j", (title) => {
    expect(appListLabel({ name: "internal", title })).toBe("internal");
  });
});

describe("compareAppListLabels", () => {
  test("orders apps by the text that is shown", () => {
    const apps = [
      { id: "A", name: "A m", title: "Z title m" },
      { id: "B", name: "Z m", title: "A title m" },
      { id: "C", name: "M m", title: '{{"Runtime title"}}' },
    ];

    const sorted = [...apps].sort(compareAppListLabels).map((app) => app.id);

    console.log("[appListLabel] sorted", sorted);
    expect(sorted).toEqual(["B", "C", "A"]);
  });

  test("answers 0 for equal shown texts", () => {
    expect(compareAppListLabels({ name: "x", title: "Same" }, { name: "y", title: " Same " })).toBe(0);
    expect(compareAppListLabels({ name: "Same" }, { name: "Same", title: "{{a}}" })).toBe(0);
  });
});
