import "@testing-library/jest-dom";
import { fireEvent, render } from "@testing-library/react";
import React, { useState } from "react";
// loaded first, as the application does: the comp modules import each other in a cycle
import "comps/queries/queryComp";
import { SingleSelectView } from "./singleSelectView";

/** The single select with and without custom tags, with the value and the typed text held as the comp holds them. */
const OPTIONS = [
  { value: "1", label: "Option 1" },
  { value: "2", label: "Option 2" },
];

let chosen: string;

function Harness({ allowCustomTags, initial = "1" }: { allowCustomTags: boolean; initial?: string }) {
  const [value, setValue] = useState(initial);
  const [inputValue, setInputValue] = useState("");
  chosen = value;
  const props: any = {
    // an option without an icon, as the icon control renders it
    options: OPTIONS.map((option) => ({ ...option, prefixIcon: <span /> })),
    allowCustomTags,
    showSearch: false,
    inputFieldStyle: {},
    childrenInputFieldStyle: {},
    style: {},
    onEvent: () => Promise.resolve(),
    onChange: setValue,
    dispatch: (action: { value: string }) => setInputValue(action.value),
  };
  return <SingleSelectView {...props} value={value} inputValue={inputValue} />;
}

const open = (container: HTMLElement) => fireEvent.mouseDown(container.querySelector(".ant-select-selector")!);
const type = (container: HTMLElement, text: string) => fireEvent.change(container.querySelector("input")!, { target: { value: text } });
const listed = () => Array.from(document.querySelectorAll(".ant-select-item-option")).map((option) => option.textContent);
const choose = (label: string) =>
  fireEvent.click(Array.from(document.querySelectorAll(".ant-select-item-option")).find((option) => option.textContent === label)!);
const shown = (container: HTMLElement) => container.querySelector(".ant-select-selection-item")?.textContent;

describe("SingleSelectView with custom tags", () => {
  test("offers the typed text first and takes it as the value", () => {
    const { container } = render(<Harness allowCustomTags />);
    open(container);
    type(container, "mine");
    expect(listed()[0]).toBe("mine");

    choose("mine");

    expect(chosen).toBe("mine");
    expect(shown(container)).toBe("mine");
  });

  test("forgets the typed value once a listed option is chosen", () => {
    const { container } = render(<Harness allowCustomTags />);
    open(container);
    type(container, "mine");
    choose("mine");
    open(container);
    choose("Option 2");

    open(container);

    console.log("[singleSelectView] listed after choosing Option 2", listed());
    expect(chosen).toBe("2");
    expect(listed()).toEqual(["Option 1", "Option 2"]);
  });

  test("shows a value that is not an option, and the placeholder for an empty one", () => {
    const custom = render(<Harness allowCustomTags initial="bound" />);
    expect(shown(custom.container)).toBe("bound");
    custom.unmount();

    const empty = render(<Harness allowCustomTags initial="" />);
    expect(empty.container.querySelector(".ant-select-selection-item")).toBeNull();
  });
});

describe("SingleSelectView without custom tags", () => {
  test("shows no value that is not an option and has no search box to type into", () => {
    const { container } = render(<Harness allowCustomTags={false} initial="bound" />);

    expect(container.querySelector(".ant-select-selection-item")).toBeNull();
    expect(container.querySelector("input")).toHaveAttribute("readonly");
  });
});
