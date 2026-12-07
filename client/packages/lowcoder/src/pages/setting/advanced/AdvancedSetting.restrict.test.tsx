import { fireEvent, render, screen, within } from "@testing-library/react";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { trans } from "i18n";
import React, { Suspense } from "react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { AnyAction, createStore } from "redux";
import { AdvancedSetting } from "./AdvancedSetting";

jest.mock("base/codeEditor/codeEditor", () => ({ CodeEditor: () => null }));
jest.mock("components/JSLibraryModal", () => ({ JSLibraryModal: () => null }));
jest.mock("components/JSLibraryTree", () => ({ JSLibraryTree: () => null }));
jest.mock("@lowcoder-ee/components/NpmRegistryConfig", () => ({ NpmRegistryConfig: () => null }));

const ORG_ID = "org1";
const HOME_APP_ID = "homeApp1";

/** The page over a store holding the given saved settings; answers the settings saves it dispatches. */
async function renderSettings(saved: Record<string, unknown>) {
  const actions: AnyAction[] = [];
  const state = {
    ui: {
      users: { user: { currentOrgId: ORG_ID } },
      commonSettings: { settings: saved },
      application: { applicationList: [] },
      org: {},
    },
  };
  const store = createStore((current: typeof state = state, action: AnyAction) => {
    actions.push(action);
    return current;
  });
  render(
    <Provider store={store}>
      <MemoryRouter>
        <Suspense fallback={null}>
          <AdvancedSetting />
        </Suspense>
      </MemoryRouter>
    </Provider>
  );
  // the page's code editor is lazy: the first render of the file waits for it
  const toggle = (await screen.findByRole("switch", { name: trans("advanced.restrictToHomeTitle") })) as HTMLButtonElement;
  const save = within(toggle.parentElement!).getByRole("button") as HTMLButtonElement;
  const saves = () =>
    actions.filter((action) => action.type === ReduxActionTypes.SET_COMMON_SETTING).map((action) => action.payload.data);
  const observe = (step: string) => {
    const seen = {
      checked: toggle.getAttribute("aria-checked"),
      switchDisabled: toggle.disabled,
      saveDisabled: save.disabled,
      saves: saves(),
    };
    console.log("[AdvancedSetting.restrict]", step, { saved }, seen);
    return seen;
  };
  return { toggle, save, observe };
}

/** The settings page's switch "Keep Non-Developers on the Homepage" (#2084 item 2). */
describe("AdvancedSetting, keeping non-developers on the homepage", () => {
  test("disables the switch while no default homepage is set", async () => {
    const { observe } = await renderSettings({});

    expect(observe("no homepage")).toEqual({ checked: "false", switchDisabled: true, saveDisabled: true, saves: [] });
  });

  test("saves the switched value, and offers Save only for a change", async () => {
    const { toggle, save, observe } = await renderSettings({ defaultHomePage: HOME_APP_ID });

    expect(observe("unset")).toEqual({ checked: "false", switchDisabled: false, saveDisabled: true, saves: [] });

    fireEvent.click(toggle);
    expect(observe("switched on")).toEqual({ checked: "true", switchDisabled: false, saveDisabled: false, saves: [] });

    fireEvent.click(save);
    expect(observe("saved").saves).toEqual([{ key: "restrictNonDevelopersToHomePage", value: true }]);
  });

  test("shows a saved restriction and saves switching it off", async () => {
    const { toggle, save, observe } = await renderSettings({
      defaultHomePage: HOME_APP_ID,
      restrictNonDevelopersToHomePage: true,
    });

    expect(observe("saved on")).toEqual({ checked: "true", switchDisabled: false, saveDisabled: true, saves: [] });

    fireEvent.click(toggle);
    fireEvent.click(save);
    expect(observe("switched off and saved").saves).toEqual([{ key: "restrictNonDevelopersToHomePage", value: false }]);
  });

  test("offers no Save after switching on and back off an unset value", async () => {
    const { toggle, observe } = await renderSettings({ defaultHomePage: HOME_APP_ID });

    fireEvent.click(toggle);
    fireEvent.click(toggle);

    expect(observe("on and off again")).toEqual({ checked: "false", switchDisabled: false, saveDisabled: true, saves: [] });
  });
});
