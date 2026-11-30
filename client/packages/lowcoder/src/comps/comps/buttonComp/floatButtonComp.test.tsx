import "comps";
import { render } from "@testing-library/react";
import React from "react";
import { ExternalEditorContext, ExternalEditorContextState } from "util/context/ExternalEditorContext";
import { FloatButtonView } from "./floatButtonComp";

const BUTTON_SELECTOR = ".ant-float-btn";

function renderFloatButton({ hidden, readOnly, buttons }: { hidden: boolean; readOnly: boolean; buttons: number }) {
  const props = {
    hidden,
    buttons: Array.from({ length: buttons }, (_, id) => ({ id, label: `button ${id}`, hidden: false, onEvent: jest.fn() })),
    badgeStyle: {},
    style: {},
    animationStyle: {},
    shape: "circle",
    buttonTheme: "primary",
  } as unknown as React.ComponentProps<typeof FloatButtonView>;
  render(
    <ExternalEditorContext.Provider value={{ readOnly } as ExternalEditorContextState}>
      <FloatButtonView {...props} />
    </ExternalEditorContext.Provider>
  );
}

describe.each([1, 2])("a floating button component with %i button(s)", (buttons) => {
  it.each([
    { hidden: false, readOnly: true, drawn: true },
    { hidden: true, readOnly: true, drawn: false },
    // the editor keeps drawing a hidden component, dimmed, so that it can be selected
    { hidden: true, readOnly: false, drawn: true },
    { hidden: false, readOnly: false, drawn: true },
  ])("hidden $hidden, view mode $readOnly: drawn $drawn", ({ drawn, ...state }) => {
    renderFloatButton({ ...state, buttons });

    expect(document.querySelector(BUTTON_SELECTOR) !== null).toBe(drawn);
  });
});
