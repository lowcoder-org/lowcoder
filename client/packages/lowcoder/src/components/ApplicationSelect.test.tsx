import { screen, within } from "@testing-library/react";
import { AppTypeEnum } from "constants/applicationConstants";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { createTestStore, renderPage } from "test/pageHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import ApplicationSelect from "./ApplicationSelect";

function app(applicationId: string, name: string, applicationType: AppTypeEnum, applicationStatus = "NORMAL") {
  return { applicationId, name, applicationType, applicationStatus };
}

const APPS = [
  app("app-1", "Alpha", AppTypeEnum.Application),
  app("app-2", "Beta", AppTypeEnum.NavLayout),
  app("mod-1", "Gamma module", AppTypeEnum.Module),
  app("app-4", "Recycled", AppTypeEnum.Application, "RECYCLED"),
];

function setup(props: Parameters<typeof ApplicationSelect>[0], apps: any[] = APPS, appId = "app-2") {
  const { store } = createTestStore({ preloadedState: { ui: { application: { applicationList: apps } } } as any });
  const dispatch = jest.spyOn(store, "dispatch");
  const rendered = renderPage(<ApplicationSelect {...props} />, { store, path: "/app/:applicationId", route: `/app/${appId}` });
  return { ...rendered, dispatch };
}

async function openOptions() {
  await setupUser().click(screen.getByRole("combobox"));
  return Array.from(document.querySelectorAll(".ant-select-item-option")).map((o) => o.textContent);
}

describe("[ApplicationSelect]", () => {
  it("offers normal applications and navigation layouts, but no modules or recycled apps", async () => {
    setup({});
    expect(await openOptions()).toEqual(["Alpha", "Beta"]);
  });

  it("does not request the application list when it is already loaded", () => {
    const { dispatch } = setup({});
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: ReduxActionTypes.FETCH_ALL_APPLICATIONS_INIT }));
  });

  it("requests the application list when there is none", () => {
    const { dispatch } = setup({}, []);
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: ReduxActionTypes.FETCH_ALL_APPLICATIONS_INIT }));
  });

  it("marks the current application and lists it first when highlightCurrent is set", async () => {
    setup({ highlightCurrent: true });
    expect(await openOptions()).toEqual(["Beta (Current)", "Alpha"]);
  });

  it("keeps the order and adds no mark without highlightCurrent", async () => {
    setup({ highlightCurrent: false });
    expect(await openOptions()).toEqual(["Alpha", "Beta"]);
  });

  it("keeps the list order when the current app is already first", async () => {
    setup({ highlightCurrent: true }, APPS, "app-1");
    expect(await openOptions()).toEqual(["Alpha (Current)", "Beta"]);
  });

  it("keeps an unrelated pair in order when the current app is not among them", async () => {
    setup({ highlightCurrent: true }, APPS, "nope");
    expect(await openOptions()).toEqual(["Alpha", "Beta"]);
  });

  it("reports the id of the chosen application", async () => {
    const onChange = jest.fn();
    const user = setupUser();
    setup({ onChange });
    await user.click(screen.getByRole("combobox"));
    await user.click(within(document.body).getByText("Beta"));
    expect(onChange).toHaveBeenCalledWith("app-2");
  });

  it("shows the selected application", () => {
    setup({ value: "app-1" });
    expect(screen.getByText("Alpha")).toBeInTheDocument();
  });

  it("can select without an onChange handler", async () => {
    const user = setupUser();
    setup({});
    await user.click(screen.getByRole("combobox"));
    await user.click(within(document.body).getByText("Alpha"));
    expect(screen.getByRole("combobox")).toBeInTheDocument();
  });
});
