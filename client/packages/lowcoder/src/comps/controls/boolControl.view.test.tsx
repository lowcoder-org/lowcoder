import { screen } from "@testing-library/react";
import { evalAndReduce } from "comps/utils";
import { findCodeEditors, renderControl } from "test/controls/controls.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { BoolControl, BoolPureControl } from "./boolControl";

const LABEL = "Enabled";
const JS_ICON_OFF = "icon-Js-Gray.svg";
const JS_ICON_ON = "icon-Js-colors.svg";

describe("BoolPureControl", () => {
  it("is off until set, and views its value", () => {
    expect(new BoolPureControl({} as any).getView()).toBe(false);
    expect(new BoolPureControl({ value: true } as any).getView()).toBe(true);
  });

  it("draws a switch that stores what it is turned to", async () => {
    const user = setupUser();
    const host = renderControl(BoolPureControl, false, (comp) => comp.propertyView({ label: LABEL }));
    expect(screen.getByText(LABEL)).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox"));
    expect(host.comp().getView()).toBe(true);
    await user.click(screen.getByRole("checkbox"));
    expect(host.comp().getView()).toBe(false);
  });

  it("draws a check box instead when asked to", async () => {
    const user = setupUser();
    const host = renderControl(BoolPureControl, false, (comp) => comp.propertyView({ label: LABEL, type: "checkbox" }));
    await user.click(screen.getByRole("checkbox"));
    expect(host.comp().getView()).toBe(true);
    await user.click(screen.getByRole("checkbox"));
    expect(host.comp().getView()).toBe(false);
  });
});

describe("BoolControl", () => {
  it("a labelled switch toggles the value, tells the caller, and keeps the stored form a boolean", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    const host = renderControl(BoolControl, false, (comp) => comp.propertyView({ label: LABEL, onChange }));
    await user.click(screen.getByRole("checkbox"));
    expect(host.comp().getView()).toBe(true);
    expect(host.comp().toJsonValue()).toBe(true);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("a switch without a caller callback still toggles", async () => {
    const user = setupUser();
    const host = renderControl(BoolControl, false, (comp) => comp.propertyView({ label: LABEL }));
    await user.click(screen.getByRole("checkbox"));
    expect(host.comp().getView()).toBe(true);
  });

  it("the JS icon next to the label switches to code mode, where the value is an expression", async () => {
    const user = setupUser();
    const host = renderControl(BoolControl, true, (comp) => comp.propertyView({ label: LABEL }));
    expect(screen.getByRole("checkbox")).toBeInTheDocument();
    await user.click(screen.getByText(JS_ICON_OFF));
    expect(host.comp().toJsonValue()).toBe("true");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    await findCodeEditors(1);
    expect(screen.getByText(JS_ICON_ON)).toBeInTheDocument();
    // and back to the switch
    await user.click(screen.getByText(JS_ICON_ON));
    expect(host.comp().toJsonValue()).toBe(true);
    expect(screen.getByRole("checkbox")).toBeInTheDocument();
  });

  it("without a label the JS icon sits after the switch, and the editor takes the row", async () => {
    const user = setupUser();
    const host = renderControl(BoolControl, "{{1 > 0}}", (comp) => comp.propertyView({}));
    await findCodeEditors(1);
    expect(host.comp().getView()).toBe(true);
    await user.click(screen.getByText(JS_ICON_ON));
    expect(host.comp().toJsonValue()).toBe(true);
    expect(screen.getByRole("checkbox")).toBeInTheDocument();
  });

  it("the unevaluated value is the expression in code mode, and empty in switch mode", () => {
    expect(new BoolControl({ value: "{{x}}" } as any).getUnEvaledValue()).toBe("{{x}}");
    expect(new BoolControl({ value: true } as any).getUnEvaledValue()).toBe("");
  });

  it("has no generic property view", () => {
    expect(() => new BoolControl({} as any).getPropertyView()).toThrow("Method not implemented.");
  });

  it("DEFAULT_TRUE starts on, and the user can still turn it off", async () => {
    const user = setupUser();
    expect(evalAndReduce(new BoolControl.DEFAULT_TRUE({} as any)).getView()).toBe(true);
    const host = renderControl(BoolControl.DEFAULT_TRUE, undefined, (comp) => comp.propertyView({ label: LABEL }));
    await user.click(screen.getByRole("checkbox"));
    expect(host.comp().getView()).toBe(false);
  });

  it("other actions reach the code control: a node update keeps the evaluated value", () => {
    const comp = evalAndReduce(new BoolControl({ value: "{{2 > 1}}" } as any));
    expect(comp.getView()).toBe(true);
    const again = evalAndReduce(comp);
    expect(again.getView()).toBe(true);
    // evaluating an unchanged comp again gives the same instance
    expect(evalAndReduce(again)).toBe(again);
  });

  it("changeDispatch gives a copy that reports to the new dispatch, with the same value", () => {
    const comp = evalAndReduce(new BoolControl({ value: "{{3 > 1}}" } as any));
    const dispatch = jest.fn();
    const copy = comp.changeDispatch(dispatch);
    expect(copy.getView()).toBe(true);
    copy.dispatchChangeValueAction("false");
    expect(dispatch).toHaveBeenCalled();
    // the old comp is untouched
    expect(comp.dispatch).not.toBe(dispatch);
  });
});
