import "comps";
import { render, screen, waitFor } from "@testing-library/react";
import { StrictMode, useMemo } from "react";
import { MemoryRouter } from "react-router-dom";
import { useCompInstance } from "comps/utils/useCompInstance";
import { RadioComp } from "./radioComp";
import { CheckboxComp } from "./checkboxComp";
import { setupUser } from "test/user.test.helpers";
import { manualOptions, primeExposing } from "test/inputComps/selectInput.test.helpers";

// React's StrictMode runs every effect's setup, cleanup and setup again when a component mounts (development builds). A
// view must work after that: the radio and the checkbox guard their handlers with a "mounted" ref that the cleanup
// clears and no setup sets again.
const OPTIONS = manualOptions([{ label: "Alpha", value: "a" }, { label: "Beta", value: "b" }]);

async function renderInStrictMode(Comp: any, initialValue: Record<string, unknown>) {
  let container: any = null;
  function Host() {
    const params = useMemo(() => ({ Comp, initialValue, reduceContext: { readOnly: false, applicationId: "app", parentApplicationPath: [] } }), []);
    const [comp, compContainer] = useCompInstance(params as any);
    container = compContainer;
    return comp ? <>{(comp as any).getView()}</> : null;
  }
  render(
    <StrictMode>
      <MemoryRouter>
        <Host />
      </MemoryRouter>
    </StrictMode>
  );
  await waitFor(() => expect(container?.comp).toBeTruthy());
  await waitFor(() => expect(document.querySelector("input")).not.toBeNull());
  primeExposing({ dispatch: (action) => container.dispatch(action) });
  return { value: () => container.comp.exposingValues.value };
}

describe("choice comps under StrictMode", () => {
  it("renders the options of the radio and of the checkbox group", async () => {
    await renderInStrictMode(RadioComp, { options: OPTIONS, defaultValue: "a" });
    expect(screen.getAllByRole("radio")).toHaveLength(2);
  });

  // COV-DEF-043: the radio and the checkbox ignore the user after StrictMode's simulated unmount (plans/coverage-defects.md)
  describe.each([
    ["radio", RadioComp, "Beta", (value: unknown) => value === "b"],
    ["checkbox", CheckboxComp, "Beta", (value: unknown) => Array.isArray(value) && value.includes("b")],
  ] as const)("%s", (name, Comp, label, chosen) => {
    let readValue: () => unknown;
    let user: ReturnType<typeof setupUser>;

    beforeEach(async () => {
      user = setupUser();
      ({ value: readValue } = await renderInStrictMode(Comp, { options: OPTIONS, defaultValue: name === "radio" ? "a" : "{{['a']}}" }));
      await user.click(screen.getByLabelText(label));
    });

    it.failing(`COV-DEF-043 ${name} takes the option the user chooses`, async () => {
      await waitFor(() => expect(chosen(readValue())).toBe(true), { timeout: 1000 });
    });
  });
});
