import { fireEvent, render, screen, within } from "@testing-library/react";
import { stubMatchMedia } from "test/browser.test.helpers";
import { BottomResCompResult } from "types/bottomRes";
import { useResultPanel } from "./index";

type Params = BottomResCompResult & { onClose: () => void };

function Host(props: Params) {
  const { header, body } = useResultPanel(props);
  return (
    <>
      <div data-testid="header">{header}</div>
      <div data-testid="body">{body}</div>
    </>
  );
}

const base = (overrides: Partial<Params> = {}): Params => ({
  success: true,
  data: "hello",
  dataType: "default",
  onClose: jest.fn(),
  ...overrides,
});

function mount(overrides: Partial<Params> = {}) {
  stubMatchMedia(false);
  const params = base(overrides);
  const view = render(<Host {...params} />);
  const rerender = (next: Partial<Params>) => view.rerender(<Host {...{ ...params, ...next }} />);
  return { ...view, params, rerender, header: screen.getByTestId("header"), body: screen.getByTestId("body") };
}

const SWITCH = "input[type='checkbox']";

describe("[resultPanel] header", () => {
  it("shows the title and the success icon for a successful result", () => {
    const { header } = mount({ title: "query1" });
    expect(within(header).getByText(/query1/)).toBeInTheDocument();
    expect(header.querySelector("svg")?.textContent).toMatch(/success/i);
  });

  it("shows the error icon for a failed result", () => {
    const { header } = mount({ success: false, title: "query1" });
    expect(header.querySelector("svg")?.textContent).toMatch(/err/i);
  });

  it("calls onClose when the close icon is clicked", () => {
    const { header, params } = mount();
    const icons = header.querySelectorAll("svg");
    fireEvent.click(icons[icons.length - 1]);
    expect(params.onClose).toHaveBeenCalledTimes(1);
  });

  describe("run time", () => {
    it.each([
      [1, "1ms"],
      [500, "500ms"],
      [999, "999ms"],
      [1000, "1s"],
      [1500, "1.5s"],
      [59999, "59.999s"],
      [60000, "1min"],
      [90000, "1.5min"],
      [3540000, "59min"],
    ])("shows %d ms as %s", (runTime, text) => {
      const { header } = mount({ runTime });
      expect(within(header).getByText(text)).toBeInTheDocument();
    });

    it("shows nothing for a run time of zero or none", () => {
      const zero = mount({ runTime: 0 });
      expect(within(zero.header).queryByText(/\d(ms|s|min|h)$/)).not.toBeInTheDocument();
    });

    // COV-DEF-209: run time of one hour or more is shown without a value (plans/coverage-defects.md)
    describe("COV-DEF-209 an hour or more", () => {
      let header: HTMLElement;
      beforeEach(() => {
        ({ header } = mount({ runTime: 2 * 60 * 60 * 1000, title: "q" }));
      });

      it("renders the title of the query regardless of the run time label", () => {
        expect(within(header).getByText(/q/)).toBeInTheDocument();
      });

      it.failing("COV-DEF-209 shows the run time as hours", () => {
        expect(within(header).getByText("2h")).toBeInTheDocument();
      });
    });
  });

  describe("type label", () => {
    it.each([
      ["an array", [1, 2, 3], "Array(3)"],
      ["an empty array", [], "Array(0)"],
      ["an object", { a: 1, b: 2 }, "Object(2 keys)"],
      ["a string", "text", "string"],
      ["a number", 5, "number"],
      ["a boolean", true, "boolean"],
      ["undefined", undefined, "undefined"],
    ])("describes %s", (_name, data, label) => {
      const { header } = mount({ data });
      expect(within(header).getByText(label)).toBeInTheDocument();
    });

    it("has no type label for a function result", () => {
      const { header } = mount({ data: () => 1, dataType: "function" });
      expect(within(header).queryByText(/string|number|Array|Object|function/)).not.toBeInTheDocument();
    });
  });
});

describe("[resultPanel] body", () => {
  it("shows the error message instead of the data", () => {
    const { body } = mount({ success: false, errorMessage: "boom", data: "ignored" });
    expect(within(body).getByText("boom")).toBeInTheDocument();
    expect(within(body).queryByText("ignored")).not.toBeInTheDocument();
  });

  it("shows plain text for a string result", () => {
    const { body } = mount({ data: "hello" });
    expect(within(body).getByText("hello")).toBeInTheDocument();
  });

  it("says that the value is a function for a function result", () => {
    const { body } = mount({ data: () => 1, dataType: "function" });
    expect(within(body).getByText("The Return Value is a Function.")).toBeInTheDocument();
  });

  it("shows a json primitive as its text", () => {
    const { body } = mount({ dataType: "json", data: 42 });
    expect(within(body).getByText("42")).toBeInTheDocument();
  });

  it("shows a json object in the json viewer", () => {
    const { body } = mount({ dataType: "json", data: { alpha: "beta" } });
    expect(body.textContent).toContain("alpha");
    expect(body.textContent).toContain("beta");
    expect(body.querySelector("table.ant-table, .ant-table")).toBeNull();
  });

  it("shows a default object in the json viewer", () => {
    const { body } = mount({ data: { gamma: "delta" } });
    expect(body.textContent).toContain("gamma");
    expect(body.textContent).toContain("delta");
  });

  it("shows an array of mixed values in the json viewer and offers no switch", () => {
    const { body, header } = mount({ data: [1, { a: 1 }] });
    expect(body.querySelector(".ant-table")).toBeNull();
    expect(header.querySelector(SWITCH)).toBeNull();
  });

  describe("an array of objects", () => {
    const rows = [
      { id: 1, name: "Ann", tags: ["x"] },
      { id: 2, name: "Bob", extra: null },
    ];

    it("is a table with one column per key found in any row", () => {
      const { body } = mount({ data: rows });
      const headers = Array.from(body.querySelectorAll("thead th")).map((th) => th.textContent);
      expect(headers).toEqual(["id", "name", "tags", "extra"]);
      expect(body.querySelectorAll("tbody tr.ant-table-row")).toHaveLength(2);
    });

    it("shows strings as they are and other values as JSON", () => {
      const { body } = mount({ data: rows });
      const cells = Array.from(body.querySelectorAll("tbody tr.ant-table-row")[0].querySelectorAll("td")).map((td) => td.textContent);
      expect(cells).toEqual(["1", "Ann", '["x"]', ""]);
      const second = Array.from(body.querySelectorAll("tbody tr.ant-table-row")[1].querySelectorAll("td")).map((td) => td.textContent);
      expect(second).toEqual(["2", "Bob", "", "null"]);
    });

    it("offers a json switch that swaps the table for the json viewer and back", () => {
      const { header } = mount({ data: rows });
      const toggle = header.querySelector(SWITCH) as HTMLInputElement;
      expect(toggle).not.toBeNull();
      expect(toggle.checked).toBe(false);
      fireEvent.click(toggle);
      expect(screen.getByTestId("body").querySelector(".ant-table")).toBeNull();
      expect(screen.getByTestId("body").textContent).toContain("Ann");
      expect((screen.getByTestId("header").querySelector(SWITCH) as HTMLInputElement).checked).toBe(true);
      fireEvent.click(screen.getByTestId("header").querySelector(SWITCH)!);
      expect(screen.getByTestId("body").querySelector(".ant-table")).not.toBeNull();
    });

    it("goes back to the table when other data arrives", () => {
      const { header, rerender } = mount({ data: rows });
      fireEvent.click(header.querySelector(SWITCH)!);
      expect(screen.getByTestId("body").querySelector(".ant-table")).toBeNull();
      rerender({ data: [{ id: 3, name: "Cy" }] });
      expect(screen.getByTestId("body").querySelector(".ant-table")).not.toBeNull();
      expect((screen.getByTestId("header").querySelector(SWITCH) as HTMLInputElement).checked).toBe(false);
    });

    it("is not a table for a json result", () => {
      const { body, header } = mount({ data: rows, dataType: "json" });
      expect(body.querySelector(".ant-table")).toBeNull();
      expect(header.querySelector(SWITCH)).toBeNull();
    });

    it("shows an error message instead of the table, switch on or not", () => {
      const { body, header } = mount({ data: rows, errorMessage: "failed", success: false });
      expect(within(body).getByText("failed")).toBeInTheDocument();
      expect(header.querySelector(SWITCH)).not.toBeNull();
    });

    it("is a table with no columns for an empty array", () => {
      const { body, header } = mount({ data: [] });
      expect(Array.from(body.querySelectorAll("thead th")).map((th) => th.textContent)).toEqual([""]);
      expect(header.querySelector(SWITCH)).not.toBeNull();
    });

    it("is not a table when one entry is not a plain object", () => {
      const { body } = mount({ data: [{ a: 1 }, null] });
      expect(body.querySelector(".ant-table")).toBeNull();
    });
  });
});
