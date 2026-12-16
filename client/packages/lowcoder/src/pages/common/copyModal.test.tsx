import { screen, waitFor, within } from "@testing-library/react";
import { AppTypeEnum, FolderMeta } from "constants/applicationConstants";
import { APPLICATION_VIEW_URL } from "constants/routesURL";
import { trans } from "i18n";
import ApplicationApi from "api/applicationApi";
import { stubMatchMedia } from "test/browser.test.helpers";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import { ORG_ID, renderAppPage, signedInUser, userState } from "test/pagesMisc/pagesMisc.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { CopyModal } from "./copyModal";
import { TypeName } from "./headerStartDropdown";

const MODAL_TIMEOUT = 20000;
const APP_ID = "app-1";
const APP_NAME = "Sales dashboard";
const COPY_NAME = "Sales dashboard copy";
const NEW_APP_ID = "app-2";
const DETAIL_URL = ApplicationApi.getAppEditingInfoURL(APP_ID);
const CREATE_URL = ApplicationApi.createApplicationURL;
const DSL = { ui: { compType: "root" } };
const FOLDER_A = "folder-a";
const FOLDER_B = "folder-b";

const folder = (folderId: string, name: string, appIds: string[] = []) =>
  ({
    folderId,
    name,
    orgId: ORG_ID,
    createBy: "u",
    createAt: 0,
    manageable: true,
    lastViewTime: 0,
    folder: true,
    subApplications: appIds.map((applicationId) => ({ applicationId })),
  }) as unknown as FolderMeta;

let windowOpen: jest.SpyInstance;
let close: jest.Mock;

beforeEach(() => {
  stubMatchMedia(false);
  windowOpen = jest.spyOn(window, "open").mockImplementation(() => null);
  registerRestorer(() => windowOpen.mockRestore());
  // jsdom reports window.location.reload() as an unimplemented navigation through console.error
  const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
  registerRestorer(() => consoleError.mockRestore());
  close = jest.fn();
});

function renderModal(options: { folders?: FolderMeta[]; name?: string; visible?: boolean } = {}) {
  const preloadedState = userState(signedInUser(), { ui: { folder: { folders: options.folders ?? [] } } } as any);
  return renderAppPage(
    <CopyModal
      visible={options.visible ?? true}
      name={options.name ?? APP_NAME}
      id={APP_ID}
      type={AppTypeEnum.Application}
      close={close}
    />,
    { preloadedState }
  );
}

const okButton = () => screen.getByRole("button", { name: trans("ok") });

async function typeCopyName(user: ReturnType<typeof setupUser>, text = COPY_NAME) {
  await user.type(screen.getByPlaceholderText(trans("home.copyNamePlaceholder", { type: TypeName[AppTypeEnum.Application].toLowerCase() })), text);
}

describe("CopyModal", () => {
  it(
    "shows the title with the name of the app and asks for a name of the copy",
    () => {
      renderModal();
      expect(screen.getByText(trans("home.copyModalTitle", { name: APP_NAME }))).toBeInTheDocument();
      expect(screen.getByText(trans("home.copyNameLabel", { type: TypeName[AppTypeEnum.Application] }))).toBeInTheDocument();
    },
    MODAL_TIMEOUT
  );

  it(
    "cuts a name longer than 25 characters to 25 characters and three dots in the title",
    () => {
      const longName = "abcdefghijklmnopqrstuvwxyz0123456789";
      renderModal({ name: longName });
      expect(screen.getByText(trans("home.copyModalTitle", { name: `${longName.substring(0, 25)}...` }))).toBeInTheDocument();
    },
    MODAL_TIMEOUT
  );

  it(
    "keeps a name of exactly 25 characters whole",
    () => {
      const name = "abcdefghijklmnopqrstuvwxy";
      expect(name).toHaveLength(25);
      renderModal({ name });
      expect(screen.getByText(trans("home.copyModalTitle", { name }))).toBeInTheDocument();
    },
    MODAL_TIMEOUT
  );

  it(
    "renders nothing while it is not visible",
    () => {
      renderModal({ visible: false });
      expect(screen.queryByRole("dialog")).toBeNull();
    },
    MODAL_TIMEOUT
  );

  it(
    "disables the ok button until a name is typed",
    async () => {
      const user = setupUser();
      renderModal();
      expect(okButton()).toBeDisabled();
      await typeCopyName(user, "x");
      expect(okButton()).toBeEnabled();
    },
    MODAL_TIMEOUT
  );

  it(
    "calls close when cancelled",
    async () => {
      const user = setupUser();
      renderModal();
      await user.click(screen.getByRole("button", { name: trans("cancel") }));
      expect(close).toHaveBeenCalled();
    },
    MODAL_TIMEOUT
  );

  it(
    "offers no folder choice when there are no folders",
    () => {
      renderModal();
      expect(screen.queryByText(trans("home.copyModalfolderLabel"))).toBeNull();
    },
    MODAL_TIMEOUT
  );

  it(
    "loads the editing version, creates the copy in the root folder with the typed name and opens it",
    async () => {
      const user = setupUser();
      const api = stubApi({
        get: { [DETAIL_URL]: { success: true, data: { applicationDSL: DSL } } },
        post: { [CREATE_URL]: { success: true, data: { applicationInfoView: { applicationId: NEW_APP_ID } } } },
      });
      renderModal();
      await typeCopyName(user);

      await user.click(okButton());

      await waitFor(() => expect(windowOpen).toHaveBeenCalledWith(APPLICATION_VIEW_URL(NEW_APP_ID, "edit")));
      expect(api.callsTo("get", DETAIL_URL)).toHaveLength(1);
      const created = api.callsTo("post", CREATE_URL);
      expect(created).toHaveLength(1);
      expect(created[0].body).toEqual({
        name: COPY_NAME,
        orgId: ORG_ID,
        applicationType: AppTypeEnum.Application,
        editingApplicationDSL: DSL,
        folderId: "",
      });
    },
    MODAL_TIMEOUT
  );

  it(
    "preselects the folder that holds the app and sends it with the copy",
    async () => {
      const user = setupUser();
      const api = stubApi({
        get: { [DETAIL_URL]: { success: true, data: { applicationDSL: DSL } } },
        post: { [CREATE_URL]: { success: true, data: { applicationInfoView: { applicationId: NEW_APP_ID } } } },
      });
      renderModal({ folders: [folder(FOLDER_A, "Folder A"), folder(FOLDER_B, "Folder B", [APP_ID])] });
      expect(screen.getByText(trans("home.copyModalfolderLabel"))).toBeInTheDocument();
      expect(screen.getByText("Folder B")).toBeInTheDocument();
      await typeCopyName(user);

      await user.click(okButton());

      await waitFor(() => expect(api.callsTo("post", CREATE_URL)).toHaveLength(1));
      expect((api.callsTo("post", CREATE_URL)[0].body as any).folderId).toBe(FOLDER_B);
    },
    MODAL_TIMEOUT
  );

  it(
    "sends the folder the user chooses in the select",
    async () => {
      const user = setupUser();
      const api = stubApi({
        get: { [DETAIL_URL]: { success: true, data: { applicationDSL: DSL } } },
        post: { [CREATE_URL]: { success: true, data: { applicationInfoView: { applicationId: NEW_APP_ID } } } },
      });
      renderModal({ folders: [folder(FOLDER_A, "Folder A"), folder(FOLDER_B, "Folder B")] });
      await typeCopyName(user);

      await user.click(screen.getByRole("combobox"));
      await user.click(await screen.findByText("Folder A", { selector: ".ant-select-item-option-content" }));
      await user.click(okButton());

      await waitFor(() => expect(api.callsTo("post", CREATE_URL)).toHaveLength(1));
      expect((api.callsTo("post", CREATE_URL)[0].body as any).folderId).toBe(FOLDER_A);
    },
    MODAL_TIMEOUT
  );

  it(
    "creates nothing when the editing version has no DSL",
    async () => {
      const user = setupUser();
      const api = stubApi({ get: { [DETAIL_URL]: { success: true, data: null } } });
      renderModal();
      await typeCopyName(user);

      await user.click(okButton());

      await waitFor(() => expect(api.callsTo("get", DETAIL_URL)).toHaveLength(1));
      expect(api.callsTo("post", CREATE_URL)).toEqual([]);
      expect(windowOpen).not.toHaveBeenCalled();
    },
    MODAL_TIMEOUT
  );

  it(
    "reports a copy error and opens nothing when creating the copy fails",
    async () => {
      const user = setupUser();
      stubApi({
        get: { [DETAIL_URL]: { success: true, data: { applicationDSL: DSL } } },
        post: { [CREATE_URL]: rejection(new Error("boom")) },
      });
      renderModal();
      await typeCopyName(user);

      await user.click(okButton());

      expect(await screen.findByText(trans("copyError"))).toBeInTheDocument();
      expect(windowOpen).not.toHaveBeenCalled();
    },
    MODAL_TIMEOUT
  );

  it(
    "does not open a copy when the server refuses to create it",
    async () => {
      const user = setupUser();
      const api = stubApi({
        get: { [DETAIL_URL]: { success: true, data: { applicationDSL: DSL } } },
        post: { [CREATE_URL]: { success: false, message: "Quota exceeded" } },
      });
      renderModal();
      await typeCopyName(user);

      await user.click(okButton());

      expect(await screen.findByText(trans("copyError"))).toBeInTheDocument();
      expect(api.callsTo("post", CREATE_URL)).toHaveLength(1);
      expect(windowOpen).not.toHaveBeenCalled();
      expect(within(document.body).queryByText("Quota exceeded")).toBeNull();
    },
    MODAL_TIMEOUT
  );
});
