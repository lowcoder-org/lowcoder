import { render, screen, within } from "@testing-library/react";
import { Dropdown, DropdownOptionLabelWithDesc } from "lowcoder-design/src/components/Dropdown";
import { stubElementSizes, stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";

const OPTIONS = [
  { label: "Alpha", value: "a", search: "first" },
  { label: "Bravo", value: "b", search: "second" },
  { label: "Charlie", value: "c", search: "third" },
] as const;

beforeEach(() => {
  stubMatchMedia(false);
  stubElementSizes(300);
});

const combobox = () => screen.getByRole("combobox");
const visibleOptions = () =>
  Array.from(document.querySelectorAll(".ant-select-item-option")).map((el) => el.textContent);

describe("[Dropdown] select mode", () => {
  it("shows the label and the selected option, and opens the list on click", async () => {
    const user = setupUser();
    render(<Dropdown options={OPTIONS} value="b" onChange={jest.fn()} label="Letter" />);
    expect(screen.getByText("Letter")).toBeInTheDocument();
    expect(document.querySelector(".ant-select-selection-item")).toHaveTextContent("Bravo");
    await user.click(combobox());
    expect(visibleOptions()).toEqual(["Alpha", "Bravo", "Charlie"]);
  });

  it("reports the value of the chosen option", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    render(<Dropdown options={OPTIONS} value="a" onChange={onChange} />);
    await user.click(combobox());
    await user.click(screen.getByText("Charlie", { selector: ".ant-select-item-option-content *, .ant-select-item-option-content" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toBe("c");
  });

  it("starts from defaultValue when uncontrolled", () => {
    render(<Dropdown options={OPTIONS} defaultValue="c" onChange={jest.fn()} />);
    expect(document.querySelector(".ant-select-selection-item")).toHaveTextContent("Charlie");
  });

  it("shows the placeholder without a value", () => {
    render(<Dropdown options={OPTIONS} onChange={jest.fn()} placeholder="pick one" />);
    expect(screen.getByText("pick one")).toBeInTheDocument();
  });

  it("does not open when disabled", async () => {
    const user = setupUser();
    render(<Dropdown options={OPTIONS} value="a" onChange={jest.fn()} disabled />);
    await user.click(combobox());
    expect(visibleOptions()).toEqual([]);
  });

  it("clears the value when allowClear is set", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    render(<Dropdown options={OPTIONS} value="a" onChange={onChange} allowClear />);
    const clear = document.querySelector(".ant-select-clear") as HTMLElement;
    await user.click(clear);
    expect(onChange).toHaveBeenCalledWith(undefined);
  });

  it("renders the custom item node in place of the label", async () => {
    const user = setupUser();
    render(
      <Dropdown options={OPTIONS} value="a" onChange={jest.fn()} itemNode={(value) => <span>{`item ${value}`}</span>} />
    );
    await user.click(combobox());
    expect(screen.getAllByText("item b").length).toBeGreaterThan(0);
  });

  it("puts the pre node above the list", async () => {
    const user = setupUser();
    render(<Dropdown options={OPTIONS} value="a" onChange={jest.fn()} preNode={() => <div>search header</div>} />);
    await user.click(combobox());
    const header = screen.getByText("search header");
    const list = document.querySelector(".ant-select-item-option") as HTMLElement;
    expect(header.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("applies the label, container and dropdown styles", () => {
    const { container } = render(
      <Dropdown
        options={OPTIONS}
        value="a"
        onChange={jest.fn()}
        label="Letter"
        labelStyle={{ minWidth: "77px" }}
        style={{ marginTop: "4px" }}
        dropdownStyle={{ minHeight: "31px" }}
        className="my-dropdown"
      />
    );
    expect(container.firstElementChild).toHaveClass("my-dropdown");
    expect(container.firstElementChild).toHaveStyle({ marginTop: "4px" });
    expect(screen.getByText("Letter").closest("div")?.parentElement).toHaveStyle({ minWidth: "77px" });
  });

  it("shows the tooltip on the label, or on the select itself when there is no label", async () => {
    const user = setupUser();
    const { unmount } = render(<Dropdown options={OPTIONS} value="a" onChange={jest.fn()} label="Letter" toolTip="pick a letter" />);
    await user.hover(screen.getByText("Letter"));
    expect(await screen.findByText("pick a letter")).toBeInTheDocument();
    unmount();

    render(<Dropdown options={OPTIONS} value="a" onChange={jest.fn()} toolTip="pick without label" />);
    await user.hover(document.querySelector(".ant-select") as HTMLElement);
    expect(await screen.findByText("pick without label")).toBeInTheDocument();
  });
});

describe("[Dropdown] placement", () => {
  it.each([
    ["right", "calc(100% - 96px)"],
    ["bottom", "calc(100% - 112px)"],
    ["modal", "calc(100% - 136px)"],
  ] as const)("leaves room for the %s label: the select is %s wide", (placement, width) => {
    render(<Dropdown options={OPTIONS} value="a" onChange={jest.fn()} label="Letter" placement={placement} />);
    const selectBox = (document.querySelector(".ant-select") as HTMLElement).parentElement!.parentElement as HTMLElement;
    expect(getComputedStyle(selectBox).width).toBe(width);
  });

  it("defaults to the right placement", () => {
    render(<Dropdown options={OPTIONS} value="a" onChange={jest.fn()} />);
    const selectBox = (document.querySelector(".ant-select") as HTMLElement).parentElement!.parentElement as HTMLElement;
    expect(getComputedStyle(selectBox).width).toBe("calc(100% - 96px)");
  });

  it("renders the radio buttons for every placement", () => {
    const { rerender } = render(<Dropdown options={OPTIONS} value="a" onChange={jest.fn()} radioButton placement="bottom" />);
    expect(document.querySelectorAll(".ant-segmented-item")).toHaveLength(OPTIONS.length);
    rerender(<Dropdown options={OPTIONS} value="a" onChange={jest.fn()} radioButton placement="modal" />);
    expect(document.querySelectorAll(".ant-segmented-item")).toHaveLength(OPTIONS.length);
  });
});

describe("[Dropdown] search", () => {
  async function search(user: ReturnType<typeof setupUser>, text: string) {
    await user.click(combobox());
    await user.type(combobox(), text);
  }

  it("filters by the text of the label, ignoring case", async () => {
    const user = setupUser();
    render(<Dropdown options={OPTIONS} onChange={jest.fn()} showSearch />);
    await search(user, "RAV");
    expect(visibleOptions()).toEqual(["Bravo"]);
  });

  it("filters by the property named in optionFilterProp when it holds text", async () => {
    const user = setupUser();
    render(<Dropdown options={OPTIONS} onChange={jest.fn()} showSearch optionFilterProp="search" />);
    await search(user, "SECOND");
    expect(visibleOptions()).toEqual(["Bravo"]);
  });

  it("falls back to the label when the filter property is not text", async () => {
    const user = setupUser();
    const options = [
      { label: "Alpha", value: "a", search: 1 },
      { label: "Bravo", value: "b", search: 2 },
    ];
    render(<Dropdown options={options} onChange={jest.fn()} showSearch optionFilterProp="search" />);
    await search(user, "bra");
    expect(visibleOptions()).toEqual(["Bravo"]);
  });

  it("matches nothing on a label that is not text", async () => {
    const user = setupUser();
    const options = [
      { label: <b>Node label</b>, value: "a" },
      { label: "Plain", value: "b" },
    ];
    render(<Dropdown options={options} onChange={jest.fn()} showSearch />);
    await search(user, "node");
    expect(visibleOptions()).toEqual([]);
  });

  it("matches a numeric label by its digits", async () => {
    const user = setupUser();
    const options = [
      { label: 10 as unknown as string, value: "ten" },
      { label: 20 as unknown as string, value: "twenty" },
    ];
    render(<Dropdown options={options} onChange={jest.fn()} showSearch />);
    await search(user, "2");
    expect(visibleOptions()).toEqual(["20"]);
  });
});

describe("[Dropdown] radio button mode", () => {
  it("shows the options as segments, marks the current one and reports the chosen value as text", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    render(<Dropdown options={OPTIONS} value="b" onChange={onChange} radioButton />);
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    const selected = document.querySelector(".ant-segmented-item-selected") as HTMLElement;
    expect(within(selected).getByText("Bravo")).toBeInTheDocument();
    await user.click(screen.getByText("Charlie"));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("c");
  });

  it("starts from defaultValue when uncontrolled", () => {
    render(<Dropdown options={OPTIONS} defaultValue="c" onChange={jest.fn()} radioButton />);
    const selected = document.querySelector(".ant-segmented-item-selected") as HTMLElement;
    expect(within(selected).getByText("Charlie")).toBeInTheDocument();
  });
});

describe("[DropdownOptionLabelWithDesc]", () => {
  it("shows the label and, when given, the description", async () => {
    const { rerender } = render(<DropdownOptionLabelWithDesc label="Option" description="what it does" />);
    expect(screen.getByText("Option")).toBeInTheDocument();
    expect(await screen.findByText("what it does")).toBeInTheDocument();
    rerender(<DropdownOptionLabelWithDesc label="Option" description="" />);
    expect(screen.queryByText("what it does")).not.toBeInTheDocument();
  });
});
