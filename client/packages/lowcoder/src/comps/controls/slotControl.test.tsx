import { fireEvent, screen, waitFor } from "@testing-library/react";
import { evalAndReduce } from "comps/utils";
import { trans } from "i18n";
import { changeChildAction } from "lowcoder-core";
import { registerRestorer } from "test/teardown.test.helpers";
import { renderControl } from "test/controls/controls.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { CanvasContainerID } from "constants/domLocators";
import { SlotConfigContext, SlotControl } from "./slotControl";

const BUTTON_TEXT = "Configure slot";
const NAMES = { genName: (base: string) => base, genCompName: () => "x" } as any;

function slot() {
  return renderControl(SlotControl, undefined, (comp) => (
    <>
      {comp.propertyView({ buttonText: BUTTON_TEXT })}
      {comp.getView()}
    </>
  ));
}

describe("SlotControl", () => {
  it("is closed at first: the modal for the slot's content is not drawn", () => {
    const host = slot();
    expect(screen.getByText(BUTTON_TEXT)).toBeInTheDocument();
    expect(host.comp().children.showConfigModal.getView()).toBe(false);
    expect(document.querySelector(".ant-modal")).toBeNull();
  });

  it("the property view button opens the modal for the slot's content", async () => {
    const user = setupUser();
    const host = slot();
    await user.click(screen.getByText(BUTTON_TEXT));
    expect(host.comp().children.showConfigModal.getView()).toBe(true);
    await waitFor(() => expect(document.querySelector(".ant-modal")).not.toBeNull());
  });

  it("the modal is drawn inside the canvas when the page has one, else in the body", async () => {
    const user = setupUser();
    const canvas = document.createElement("div");
    canvas.id = CanvasContainerID;
    document.body.appendChild(canvas);
    registerRestorer(() => canvas.remove());
    slot();
    await user.click(screen.getByText(BUTTON_TEXT));
    await waitFor(() => expect(canvas.querySelector(".ant-modal")).not.toBeNull());
    canvas.remove();
  });

  it("the modal is as wide as the slot's configuration says, 520 pixels without one", async () => {
    const user = setupUser();
    const widthOf = async (width?: number) => {
      const host = renderControl(
        SlotControl,
        undefined,
        (comp) => (
          <SlotConfigContext.Provider value={width === undefined ? ({} as any) : { modalWidth: width }}>
            {comp.propertyView({ buttonText: BUTTON_TEXT })}
            {comp.getView()}
          </SlotConfigContext.Provider>
        )
      );
      await user.click(screen.getByText(BUTTON_TEXT));
      const modal = await waitFor(() => {
        const found = document.querySelector<HTMLElement>(".ant-modal");
        expect(found).not.toBeNull();
        return found!;
      });
      const value = modal.style.width;
      host.view.unmount();
      return value;
    };
    expect(await widthOf(700)).toBe("700px");
    expect(await widthOf(undefined)).toBe("520px");
  });

  it("closing the modal clears the open flag again", async () => {
    const user = setupUser();
    const host = slot();
    await user.click(screen.getByText(BUTTON_TEXT));
    await waitFor(() => expect(document.querySelector(".ant-modal-close")).not.toBeNull());
    await user.click(document.querySelector(".ant-modal-close") as HTMLElement);
    expect(host.comp().children.showConfigModal.getView()).toBe(false);
  });

  it("the open flag is state, not saved with the app", () => {
    const host = slot();
    host.dispatch(changeChildAction("showConfigModal", true, false));
    expect(host.comp().children.showConfigModal.getView()).toBe(true);
    expect(host.comp().toJsonValue()).not.toHaveProperty("showConfigModal", true);
    host.view.unmount();
  });

  it("the default property view button says 'configure slot view' and opens the modal as well", () => {
    const host = renderControl(SlotControl, undefined, (comp) => comp.getPropertyView());
    const button = screen.getByText(trans("slotControl.configSlotView"));
    fireEvent.click(button);
    expect(host.comp().children.showConfigModal.getView()).toBe(true);
  });

  it("a pasted copy keeps the slot's own settings and takes the container's paste value", () => {
    const comp = evalAndReduce(new SlotControl({} as any));
    const containerPaste = { layout: { pasted: true } };
    jest.spyOn(comp.children.container, "getPasteValue").mockReturnValue(containerPaste as any);
    const pasted = comp.getPasteValue(NAMES) as any;
    expect(pasted.container).toBe(containerPaste);
    expect(Object.keys(pasted)).toEqual(expect.arrayContaining(Object.keys(comp.toJsonValue() as object)));
  });
});
