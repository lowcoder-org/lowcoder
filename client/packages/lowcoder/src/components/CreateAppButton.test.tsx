import { renderHook } from "@testing-library/react";
import { screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { AppTypeEnum } from "constants/applicationConstants";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { createTestStore, renderPage } from "test/pageHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import CreateAppButton, { useCreateApp } from "./CreateAppButton";

const USER = { username: "bob", currentOrgId: "org-9" };

function state(applicationList: any[] = [], isApplicationCreating = false) {
  return {
    ui: { users: { user: USER }, application: { applicationList, loadingStatus: { isApplicationCreating } } },
  } as any;
}

const app = (name: string, applicationType: AppTypeEnum, status = "NORMAL") => ({
  name,
  applicationType,
  applicationStatus: status,
});

function setup(type: AppTypeEnum, preloadedState = state(), onSuccess?: () => void) {
  const { store } = createTestStore({ preloadedState });
  const dispatch = jest.spyOn(store, "dispatch");
  renderPage(<CreateAppButton type={type} onSuccess={onSuccess} />, { store });
  return dispatch;
}

const created = (dispatch: jest.SpyInstance) =>
  dispatch.mock.calls.map((c) => c[0]).filter((a) => a.type === ReduxActionTypes.CREATE_APPLICATION_INIT);

describe("[CreateAppButton]", () => {
  it("labels the button with the type name", () => {
    setup(AppTypeEnum.Module);
    expect(screen.getByText("Create Module")).toBeInTheDocument();
  });

  it("shows the creating label and ignores clicks while an application is created", async () => {
    const dispatch = setup(AppTypeEnum.Application, state([], true));
    await setupUser().click(screen.getByText("Creating..."));
    expect(created(dispatch)).toHaveLength(0);
  });

  it("creates an application named after the user with the next free number", async () => {
    const dispatch = setup(
      AppTypeEnum.Application,
      state([
        app("bob's new app 1", AppTypeEnum.Application),
        app("bob's new app 3", AppTypeEnum.Application),
        app("bob's new app 7", AppTypeEnum.Module),
        app("bob's new app 9", AppTypeEnum.Application, "RECYCLED"),
      ])
    );
    await setupUser().click(screen.getByText("Create App"));
    const [action] = created(dispatch);
    expect(action.payload).toMatchObject({
      applicationType: AppTypeEnum.Application,
      applicationName: "bob's new app 4",
      orgId: USER.currentOrgId,
      dsl: {},
    });
    expect(action.payload.onSuccess).toEqual(expect.any(Function));
  });

  it("creates a module with the module dsl", async () => {
    const dispatch = setup(AppTypeEnum.Module);
    await setupUser().click(screen.getByText("Create Module"));
    expect(created(dispatch)[0].payload).toMatchObject({
      applicationType: AppTypeEnum.Module,
      dsl: { ui: { compType: "module", comp: {} } },
    });
  });

  it("creates a navigation layout with the nav dsl and hands over the success callback", async () => {
    const onSuccess = jest.fn();
    const dispatch = setup(AppTypeEnum.NavLayout, state(), onSuccess);
    await setupUser().click(screen.getByText(/^Create /));
    const { payload } = created(dispatch)[0];
    expect(payload).toMatchObject({ applicationType: AppTypeEnum.NavLayout, dsl: { ui: { compType: "nav", comp: {} } } });
    expect(payload.onSuccess).toBe(onSuccess);
  });
});

describe("[useCreateApp]", () => {
  it("returns the create function, the creating flag and the type name", () => {
    const { store } = createTestStore({ preloadedState: state([], true) });
    const { result } = renderHook(() => useCreateApp(AppTypeEnum.Module), {
      wrapper: ({ children }) => <Provider store={store}>{children}</Provider>,
    });
    const [handleCreate, isCreating, typeName] = result.current;
    expect(handleCreate).toEqual(expect.any(Function));
    expect(isCreating).toBe(true);
    expect(typeName).toBe("Module");
  });
});
