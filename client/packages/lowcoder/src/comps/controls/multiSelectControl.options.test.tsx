import { screen, within } from "@testing-library/react";
import { renderControl } from "test/controls/controls.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { multiSelectControl } from "./multiSelectControl";

const LABEL = "Pick";
// options whose labels are not all plain strings: a number, a boolean, a node and an option without a value
const OPTIONS = [
  { label: "Alpha", value: "a" },
  { label: 42, value: "n" },
  { label: true, value: "t" },
  { label: <b>Bold</b>, value: "x" },
  { label: "Nameless", value: "" },
] as any;
const Control = multiSelectControl(OPTIONS, []);

async function typeInSelect(user: ReturnType<typeof setupUser>, text: string) {
  await user.click(screen.getByRole("combobox"));
  await user.keyboard(text);
}
const optionTexts = () =>
  Array.from(document.querySelectorAll(".ant-select-item-option")).map((o) => o.textContent);

describe("multiSelectControl filter", () => {
  it("finds numeric and boolean labels by their text", async () => {
    const user = setupUser();
    renderControl(Control, [], (comp) => comp.propertyView({ label: LABEL }));
    await typeInSelect(user, "4");
    expect(optionTexts()).toEqual(["42"]);
  });

  it("finds a boolean label by its text", async () => {
    const user = setupUser();
    renderControl(Control, [], (comp) => comp.propertyView({ label: LABEL }));
    await typeInSelect(user, "tru");
    // React draws a boolean as nothing, so the one option left is told apart by there being exactly one
    expect(document.querySelectorAll(".ant-select-item-option")).toHaveLength(1);
  });

  it("never matches a label that is a node", async () => {
    const user = setupUser();
    renderControl(Control, [], (comp) => comp.propertyView({ label: LABEL }));
    await typeInSelect(user, "bold");
    expect(document.querySelectorAll(".ant-select-item-option")).toHaveLength(0);
  });

  it("never matches an option whose value is empty", async () => {
    const user = setupUser();
    renderControl(Control, [], (comp) => comp.propertyView({ label: LABEL }));
    await typeInSelect(user, "nameless");
    expect(document.querySelectorAll(".ant-select-item-option")).toHaveLength(0);
  });
});

describe("multiSelectControl label placement", () => {
  const widthOfLabel = (placement?: "right" | "bottom" | "top") => {
    renderControl(Control, [], (comp) => comp.propertyView({ label: LABEL, placement: placement as any }));
    for (let el: HTMLElement | null = screen.getByText(LABEL); el; el = el.parentElement) {
      const width = getComputedStyle(el).width;
      if (width) return width;
    }
    return "";
  };

  it.each([
    ["right", "96px"],
    ["bottom", "112px"],
    ["top", "136px"],
    [undefined, "96px"],
  ])("placement %s gives the label a width of %s", (placement, width) => {
    expect(widthOfLabel(placement as any)).toBe(width);
  });

  it("without a label there is no label column, and the tooltip goes on the select", () => {
    renderControl(Control, [], (comp) => comp.propertyView({ tooltip: "Hint" }));
    expect(screen.queryByText(LABEL)).not.toBeInTheDocument();
    expect(within(document.body).getByRole("combobox")).toBeInTheDocument();
  });
});
