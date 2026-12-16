import "@testing-library/jest-dom";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { AppTypeEnum, ApplicationDetail } from "constants/applicationConstants";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { APPLICATION_VIEW_URL } from "constants/routesURL";
import { HomeResTypeEnum } from "types/homeRes";
import { HomeResInfo } from "util/homeResUtils";
import { setupUser } from "test/user.test.helpers";
import { appMeta, folderMeta, HOME_TEST_TIMEOUT_MS, homeTest, homeUser, renderHome, spyHistory, USER_NAME } from "test/home/home.test.helpers";
import { newAppPrefix, useCreateHomeRes } from "./useCreateHomeRes";

const NEW_APP_ID = "created-1";

function Harness(props: { setModify?: (value: unknown) => void; types?: HomeResTypeEnum[] }) {
  const [create, isCreating] = useCreateHomeRes(props.setModify ?? jest.fn(), false);
  return (
    <>
      <output data-testid="creating">{String(isCreating)}</output>
      {(props.types ?? [HomeResTypeEnum.Application, HomeResTypeEnum.Module, HomeResTypeEnum.NavLayout, HomeResTypeEnum.MobileTabLayout, HomeResTypeEnum.Folder]).map((type) => (
        <button key={type} onClick={() => create(type)}>
          {`create ${HomeResTypeEnum[type]}`}
        </button>
      ))}
    </>
  );
}

const state = (overrides: Record<string, unknown> = {}) =>
  ({ ui: { application: { applicationList: [], ...overrides } } }) as never;

const created = (actionsOfType: (type: string) => any[]) => actionsOfType(ReduxActionTypes.CREATE_APPLICATION_INIT);

describe("newAppPrefix", () => {
  homeTest("names an app after its user and its type in lower case", () => {
    expect(newAppPrefix("alice")).toBe("alice's new app ");
    expect(newAppPrefix("alice", AppTypeEnum.Module)).toBe("alice's new module ");
  });

  homeTest("a navigation layout has its own wording", () => {
    expect(newAppPrefix("alice", AppTypeEnum.NavLayout)).toBe("alice's pc navigation ");
    expect(newAppPrefix("alice", AppTypeEnum.NavLayout)).not.toBe(newAppPrefix("alice", AppTypeEnum.MobileTabLayout));
  });
});

describe("useCreateHomeRes applications", () => {
  homeTest("creates an application named after the user with the layout of its type, in the workspace", async () => {
    const user = setupUser();
    const { actionsOfType } = renderHome(<Harness />, { state: state() });

    await user.click(screen.getByText("create Application"));

    expect(created(actionsOfType)).toHaveLength(1);
    expect(created(actionsOfType)[0].payload).toMatchObject({
      applicationType: AppTypeEnum.Application,
      applicationName: `${newAppPrefix(USER_NAME, AppTypeEnum.Application)}1`,
      orgId: "org-1",
      dsl: { ui: { compType: "normal", comp: {} } },
      folderId: undefined,
    });
  });

  // a fresh page per type: the first creation marks the store as busy, which is the behaviour of the last test of this block
  test.each([
    ["Module", AppTypeEnum.Module, "module"],
    ["NavLayout", AppTypeEnum.NavLayout, "nav"],
    ["MobileTabLayout", AppTypeEnum.MobileTabLayout, "mobileTabLayout"],
  ])("a new %s gets the layout of its type in the new document", async (key, type, compType) => {
    const user = setupUser();
    const { actionsOfType } = renderHome(<Harness />, { state: state() });

    await user.click(screen.getByText(`create ${key}`));

    expect(created(actionsOfType)).toHaveLength(1);
    expect(created(actionsOfType)[0].payload).toMatchObject({ applicationType: type, dsl: { ui: { compType, comp: {} } } });
    expect(created(actionsOfType)[0].payload.applicationName.startsWith(newAppPrefix(USER_NAME, type))).toBe(true);
  }, HOME_TEST_TIMEOUT_MS);

  homeTest("a second request while the first one is running is ignored", async () => {
    const user = setupUser();
    const { actionsOfType } = renderHome(<Harness />, { state: state() });
    await user.click(screen.getByText("create Module"));
    expect(screen.getByTestId("creating")).toHaveTextContent("true");
    await user.click(screen.getByText("create NavLayout"));
    expect(created(actionsOfType)).toHaveLength(1);
  });

  homeTest("the number continues after the highest one used by an app of the same type, not by other types", async () => {
    const user = setupUser();
    const prefix = newAppPrefix(USER_NAME, AppTypeEnum.Application);
    const list = [
      appMeta({ applicationId: "a1", name: `${prefix}1` }),
      appMeta({ applicationId: "a2", name: `${prefix}4` }),
      appMeta({ applicationId: "m1", name: `${prefix}9`, applicationType: AppTypeEnum.Module }),
    ];
    const { actionsOfType } = renderHome(<Harness />, { state: state({ applicationList: list }) });

    await user.click(screen.getByText("create Application"));
    expect(created(actionsOfType)[0].payload.applicationName).toBe(`${prefix}5`);
  });

  homeTest("an app created inside a folder is put in that folder", async () => {
    const user = setupUser();
    const { actionsOfType } = renderHome(<Harness />, { state: state(), route: "/folder/f-3", path: "/folder/:folderId" });
    await user.click(screen.getByText("create Application"));
    expect(created(actionsOfType)[0].payload.folderId).toBe("f-3");
  });

  homeTest("when it is created the editor opens, with the guide for users who have not seen it", async () => {
    const { push } = spyHistory();
    const user = setupUser();
    const { actionsOfType } = renderHome(<Harness />, {
      state: state(),
      user: homeUser({ userStatus: { newUserGuidance: false, olderUserNonDevPopup: true } }),
    });
    await user.click(screen.getByText("create Application"));

    created(actionsOfType)[0].payload.onSuccess({ applicationInfoView: { applicationId: NEW_APP_ID } } as ApplicationDetail);

    expect(push).toHaveBeenCalledWith({ pathname: APPLICATION_VIEW_URL(NEW_APP_ID, "edit"), state: { showNewUserGuide: true } });
  });

  homeTest("without the guide for users who have seen it", async () => {
    const { push } = spyHistory();
    const user = setupUser();
    const { actionsOfType } = renderHome(<Harness />, { state: state() });
    await user.click(screen.getByText("create Application"));
    created(actionsOfType)[0].payload.onSuccess({ applicationInfoView: { applicationId: NEW_APP_ID } } as ApplicationDetail);
    expect(push).toHaveBeenCalledWith({ pathname: APPLICATION_VIEW_URL(NEW_APP_ID, "edit"), state: { showNewUserGuide: false } });
  });

  homeTest("while an app is being created another request is ignored and the flag is reported", async () => {
    const user = setupUser();
    const { actionsOfType } = renderHome(<Harness />, { state: state({ loadingStatus: { isApplicationCreating: true } }) });
    expect(screen.getByTestId("creating")).toHaveTextContent("true");

    await user.click(screen.getByText("create Application"));
    await user.click(screen.getByText("create Folder"));

    expect(created(actionsOfType)).toHaveLength(0);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("useCreateFolder through useCreateHomeRes", () => {
  const FOLDERS = { ui: { folder: { folders: [folderMeta({ folderId: "f-a", name: "Taken" }), folderMeta({ folderId: "f-b", name: "Inner", parentFolderId: "f-a" })] } } } as never;

  async function openFolderDialog(user: ReturnType<typeof setupUser>) {
    await user.click(screen.getByText("create Folder"));
    return screen.findByRole("dialog");
  }

  // lets the pending form microtasks run without a timer
  const settle = () => act(async () => {});

  homeTest("the Create button creates the folder in the workspace and the current folder", async () => {
    const user = setupUser();
    const { actionsOfType } = renderHome(<Harness />, { state: FOLDERS, route: "/folder/f-a", path: "/folder/:folderId" });
    const dialog = await openFolderDialog(user);
    expect(within(dialog).getByText(trans("home.createFolder"))).toBeInTheDocument();
    expect(within(dialog).getByText(trans("home.createFolderSubTitle"))).toBeInTheDocument();

    await user.type(within(dialog).getByRole("textbox"), "Reports");
    await user.click(within(dialog).getByRole("button", { name: trans("create") }));

    await waitFor(() => expect(actionsOfType(ReduxActionTypes.CREATE_FOLDER_INIT)).toHaveLength(1));
    // the field has already left the page when the action is built in this test environment (see COV-DEF-529), so the name is not asserted here
    expect(actionsOfType(ReduxActionTypes.CREATE_FOLDER_INIT)[0].payload).toMatchObject({ orgId: "org-1", parentFolderId: "f-a" });
  });

  homeTest("a folder at the root has no parent, and the owner's flag is toggled when the server has created it", async () => {
    const user = setupUser();
    const setModify = jest.fn();
    const { actionsOfType } = renderHome(<Harness setModify={setModify} />, { state: FOLDERS });
    const dialog = await openFolderDialog(user);
    await user.type(within(dialog).getByRole("textbox"), "Top");
    await user.click(within(dialog).getByRole("button", { name: trans("create") }));
    await waitFor(() => expect(actionsOfType(ReduxActionTypes.CREATE_FOLDER_INIT)).toHaveLength(1));
    const action = actionsOfType(ReduxActionTypes.CREATE_FOLDER_INIT)[0];
    expect(action.payload.parentFolderId).toBeUndefined();
    expect(setModify).not.toHaveBeenCalled();

    act(() => action.onSuccessCallback({}));

    expect(setModify).toHaveBeenCalledTimes(1);
    expect(setModify.mock.calls[0][0](false)).toBe(true);
    expect(setModify.mock.calls[0][0](true)).toBe(false);
  });

  // fireEvent: a real Enter key also submits the form implicitly, whose validation supersedes the one of the key handler and the
  // folder is never created (COV-DEF-529, no Jest reproduction: the superseded validation is an unhandled rejection)
  homeTest("the Enter key handler of the name field creates the named folder, and the dialog closes once the folder exists", async () => {
    const user = setupUser();
    const setModify = jest.fn();
    const { actionsOfType } = renderHome(<Harness setModify={setModify} />, { state: FOLDERS });
    const dialog = await openFolderDialog(user);
    const input = within(dialog).getByRole("textbox");
    await user.type(input, "Quick");
    await settle();

    fireEvent.keyDown(input, { key: "Enter", code: "Enter", keyCode: 13, charCode: 13 });

    await waitFor(() => expect(actionsOfType(ReduxActionTypes.CREATE_FOLDER_INIT)).toHaveLength(1));
    expect(actionsOfType(ReduxActionTypes.CREATE_FOLDER_INIT)[0].payload).toEqual({ name: "Quick", orgId: "org-1", parentFolderId: undefined });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(setModify).not.toHaveBeenCalled();

    act(() => actionsOfType(ReduxActionTypes.CREATE_FOLDER_INIT)[0].onSuccessCallback({}));

    expect(setModify).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  homeTest("a failure of the server after Enter leaves the dialog and the owner's flag alone", async () => {
    const user = setupUser();
    const setModify = jest.fn();
    const { actionsOfType } = renderHome(<Harness setModify={setModify} />, { state: FOLDERS });
    const dialog = await openFolderDialog(user);
    const input = within(dialog).getByRole("textbox");
    await user.type(input, "Quick");
    await settle();
    fireEvent.keyDown(input, { key: "Enter", code: "Enter", keyCode: 13, charCode: 13 });
    await waitFor(() => expect(actionsOfType(ReduxActionTypes.CREATE_FOLDER_INIT)).toHaveLength(1));

    act(() => actionsOfType(ReduxActionTypes.CREATE_FOLDER_INIT)[0].onErrorCallback());

    expect(setModify).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  homeTest("a name that exists only in another folder is accepted at the root", async () => {
    const user = setupUser();
    const { actionsOfType } = renderHome(<Harness />, { state: FOLDERS });
    const dialog = await openFolderDialog(user);
    await user.type(within(dialog).getByRole("textbox"), "Inner");
    await user.click(within(dialog).getByRole("button", { name: trans("create") }));
    await waitFor(() => expect(actionsOfType(ReduxActionTypes.CREATE_FOLDER_INIT)).toHaveLength(1));
  });
});
