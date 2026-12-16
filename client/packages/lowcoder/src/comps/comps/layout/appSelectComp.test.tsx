import { mountComp } from "test/compHarness.test.helpers";
import { screen } from "@testing-library/react";
import { reduxStore } from "redux/store/store";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { AppTypeEnum } from "constants/applicationConstants";
import { AppSelectComp } from "comps/comps/layout/appSelectComp";
import { setupUser } from "test/user.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { renderEditorPanel } from "test/modulesNav/modulesNav.test.helpers";
import { trans } from "i18n";

const SELECTED_APP_ID = "app-sales";
const apps = [
  { applicationId: SELECTED_APP_ID, name: "Sales dashboard", applicationType: AppTypeEnum.Application, applicationStatus: "NORMAL" },
  { applicationId: "app-hr", name: "HR portal", applicationType: AppTypeEnum.Application, applicationStatus: "NORMAL" },
  { applicationId: "module-1", name: "A module", applicationType: AppTypeEnum.Module, applicationStatus: "NORMAL" },
  { applicationId: "app-old", name: "Recycled app", applicationType: AppTypeEnum.Application, applicationStatus: "RECYCLED" },
];

function loadApplications(list: object[]) {
  reduxStore.dispatch({ type: ReduxActionTypes.FETCH_ALL_APPLICATIONS_SUCCESS, payload: list });
}

function spyOnDispatch() {
  const spy = jest.spyOn(reduxStore, "dispatch");
  registerRestorer(() => spy.mockRestore());
  return spy;
}

describe("AppSelectComp", () => {
  it("reads the selected app id from its appId child", async () => {
    const { comp } = await mountComp(AppSelectComp, { appId: SELECTED_APP_ID });

    expect(comp().getAppId()).toBe(SELECTED_APP_ID);
  });

  it("asks for the application list when the store has none", async () => {
    const dispatch = spyOnDispatch();

    await renderEditorPanel(AppSelectComp, { appId: "" }, (comp) => comp.propertyView({}));

    const requested = dispatch.mock.calls.filter(([action]) => (action as any).type === ReduxActionTypes.FETCH_ALL_APPLICATIONS_INIT);
    expect(requested).toHaveLength(1);
  });

  it("offers only the normal applications, not modules or recycled ones, and shows the selected one", async () => {
    const user = setupUser();
    loadApplications(apps);
    const dispatch = spyOnDispatch();

    await renderEditorPanel(AppSelectComp, { appId: SELECTED_APP_ID }, (comp) => comp.propertyView({}));
    await user.click(screen.getByRole("combobox"));

    const optionLabels = (await screen.findAllByRole("option")).map((option) => option.getAttribute("aria-label") ?? option.textContent);
    console.log("[appSelectComp] options", optionLabels);
    expect(optionLabels).toEqual(["Sales dashboard", "HR portal"]);
    expect(dispatch.mock.calls.filter(([action]) => (action as any).type === ReduxActionTypes.FETCH_ALL_APPLICATIONS_INIT)).toHaveLength(0);
    expect(screen.getAllByText("Sales dashboard").length).toBeGreaterThan(0);
  });

  it("stores the chosen app id and reports the app label to the caller", async () => {
    const user = setupUser();
    loadApplications(apps);
    const onAppChange = jest.fn();

    const { mounted } = await renderEditorPanel(AppSelectComp, { appId: SELECTED_APP_ID }, (comp) => comp.propertyView({ onAppChange }));
    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: "HR portal" }));

    expect(mounted.comp().getAppId()).toBe("app-hr");
    expect(onAppChange).toHaveBeenCalledWith("HR portal");
  });

  it("changes the app without a caller callback", async () => {
    const user = setupUser();
    loadApplications(apps);

    const { mounted } = await renderEditorPanel(AppSelectComp, { appId: SELECTED_APP_ID }, (comp) => comp.propertyView({}));
    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: "HR portal" }));

    expect(mounted.comp().getAppId()).toBe("app-hr");
  });

  it("labels the dropdown with the choose-app text", async () => {
    loadApplications(apps);

    await renderEditorPanel(AppSelectComp, { appId: SELECTED_APP_ID }, (comp) => comp.propertyView({}));

    expect(screen.getByText(trans("aggregation.chooseApp"))).toBeInTheDocument();
  });
});
