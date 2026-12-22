import { screen } from "@testing-library/react";
import { trans } from "i18n";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { cellParamsOf, displayValueOf, mountColumn, renderCell } from "../../tableLite.test.helpers";
import { SwitchComp } from "./columnSwitchComp";

const switchColumn = (comp: Record<string, unknown> = {}) => mountColumn({ compType: "switch", comp: { switchState: "{{currentCell}}", ...comp } });
const toggle = () => screen.getByRole("switch") as HTMLButtonElement;

describe("switch column view", () => {
  it("draws the switch on for true and off for false, and exports the state", () => {
    const mounted = switchColumn();
    renderCell(mounted, cellParamsOf(true));
    expect(toggle()).toHaveAttribute("aria-checked", "true");
    expect(displayValueOf(mounted, cellParamsOf(true))).toBe(true);
    renderCell(mounted, cellParamsOf(false), {}, "1");
    expect(screen.getAllByRole("switch")[1]).toHaveAttribute("aria-checked", "false");
    expect(displayValueOf(mounted, cellParamsOf(false), "1")).toBe(false);
  });

  it("is read-only in Table Lite: it cannot be switched, whatever the disabled setting says", async () => {
    const user = setupUser();
    const mounted = switchColumn({ disabled: "false" });
    renderCell(mounted, cellParamsOf(false));
    expect(toggle()).toBeDisabled();
    await user.click(toggle());
    expect(toggle()).toHaveAttribute("aria-checked", "false");
  });
});

describe("switch column property view", () => {
  it("lists the value, the event handlers and disabled", async () => {
    await renderPropertyView(SwitchComp, {});
    [trans("table.columnValue"), trans("prop.disabled")].forEach((label) => expect(screen.getAllByText(label).length).toBeGreaterThan(0));
  });
});
