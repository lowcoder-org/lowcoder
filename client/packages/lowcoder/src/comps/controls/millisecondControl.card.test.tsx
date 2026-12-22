import { screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { evalAndReduce } from "comps/utils";
import { findCodeEditors, renderControl } from "test/controls/controls.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { millisecondsControl } from "./millisecondControl";

const state = { nameAndExposingInfo: () => ({}) };

async function focusedCardText(Control: any, text: string) {
  const user = setupUser();
  renderControl(Control, text, (comp: any) => comp.propertyView({ label: "Delay" }), { editorState: state });
  const [editor] = await findCodeEditors(1);
  await user.click(editor.querySelector(".cm-content")!);
  await screen.findByRole("alert");
}

describe("millisecondsControl: what the card shows under the editor", () => {
  it.each([
    ["{{1500}}", "1s 500ms"],
    ["{{2000}}", "2s"],
    ["{{250}}", "250ms"],
    ["{{0}}", "0ms"],
  ])("%s is shown as %s", async (text, shown) => {
    await focusedCardText(millisecondsControl({ right: 100000 }), text);
    await waitFor(() => expect(document.body.textContent).toContain(shown));
  });

  it("an unreadable text without a default is reported as a type error", async () => {
    await focusedCardText(millisecondsControl({}), "xx");
    await waitFor(() => expect(document.body.textContent).toContain(trans("millisecondsControl.timeoutTypeError", { value: "xx" })));
  });
});

describe("millisecondsControl: values", () => {
  const Control = millisecondsControl({});
  const viewOf = (value: string) => evalAndReduce(new Control({ value } as any)).getView();

  it("an empty text is zero without a default", () => {
    expect(viewOf("")).toBe(0);
    expect(viewOf("   ")).toBe(0);
  });

  it("an unreadable text without a default is an error and the view falls back to zero", () => {
    expect(viewOf("xx")).toBe(0);
    expect(viewOf("5 minutes")).toBe(0);
  });

  it("units are case-insensitive and surrounding spaces are ignored", () => {
    expect(viewOf(" 2S ")).toBe(2000);
    expect(viewOf("15MS")).toBe(15);
  });

  it("a value in seconds with a unit of seconds is limited by the range given in seconds", () => {
    const Seconds = millisecondsControl({ left: 1, right: 2, unit: "s" });
    const view = (value: string) => evalAndReduce(new Seconds({ value } as any)).getView();
    expect(view("1500ms")).toBe(1500);
    expect(view("500ms")).toBe(1000);
    expect(view("5s")).toBe(2000);
  });
});
