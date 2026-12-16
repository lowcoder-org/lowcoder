import "@testing-library/jest-dom";
import { screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { AppTypeEnum } from "constants/applicationConstants";
import { APPLICATION_VIEW_URL } from "constants/routesURL";
import { axiosError, failure, stubApi } from "test/httpBoundary.test.helpers";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { HOME_TEST_TIMEOUT_MS, homeTest, mountMessages, renderHome, spyHistory } from "test/home/home.test.helpers";
import { AppImport, exportApplicationAsJSONFile } from "./AppImport";

const APP_ID = "app-1";
const DETAIL_URL = `/applications/${APP_ID}`;
const CREATE_URL = "/applications";
const BAD_GATEWAY = 502;
const EXPORT_LINK_ID = "t--export-app-link";
const OBJECT_URL = "blob:test/1";
const DSL = { ui: { compType: "normal", comp: {} } };

const detailResponse = (overrides: Record<string, unknown> = {}) => ({
  success: true,
  data: {
    applicationInfoView: { name: "Invoices", createAt: 11, createBy: "alice", applicationId: APP_ID, applicationType: AppTypeEnum.Module, extra: "ignored" },
    applicationDSL: DSL,
    ...overrides,
  },
});

/** What the browser is asked to download: the blob, its URL and the attributes of the link that is clicked. */
function stubDownload() {
  const blobs: Blob[] = [];
  const revoked: string[] = [];
  const clicked: { href: string; download: string; id: string; attached: boolean }[] = [];
  restoreProperty(URL, "createObjectURL", Object.getOwnPropertyDescriptor(URL, "createObjectURL"));
  restoreProperty(URL, "revokeObjectURL", Object.getOwnPropertyDescriptor(URL, "revokeObjectURL"));
  Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: (blob: Blob) => (blobs.push(blob), OBJECT_URL) });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: (url: string) => revoked.push(url) });
  const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push({ href: this.href, download: this.download, id: this.id, attached: document.body.contains(this) });
  });
  registerRestorer(() => click.mockRestore());
  return { blobs, revoked, clicked };
}

const readBlob = (blob: Blob) =>
  new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(blob);
  });

describe("exportApplicationAsJSONFile", () => {
  homeTest("downloads the editing version of the app as a JSON file named after it, and cleans up the link and the URL", async () => {
    const http = stubApi({ get: { [DETAIL_URL]: detailResponse() } });
    const download = stubDownload();
    mountMessages();

    exportApplicationAsJSONFile(APP_ID);

    await waitFor(() => expect(download.clicked).toHaveLength(1));
    expect(http.callsTo("get", DETAIL_URL)).toHaveLength(1);
    expect(download.clicked[0]).toEqual({ href: OBJECT_URL, download: "Invoices.json", id: EXPORT_LINK_ID, attached: true });
    expect(document.getElementById(EXPORT_LINK_ID)).toBeNull();
    expect(download.revoked).toEqual([OBJECT_URL]);
    expect(download.blobs[0].type).toBe("application/json");
    expect(JSON.parse(await readBlob(download.blobs[0]))).toEqual({
      applicationInfo: { name: "Invoices", createAt: 11, createBy: "alice", applicationId: APP_ID, applicationType: AppTypeEnum.Module },
      applicationDSL: DSL,
    });
  });

  homeTest("a link left by an earlier export is removed first", async () => {
    stubApi({ get: { [DETAIL_URL]: detailResponse() } });
    stubDownload();
    mountMessages();
    const stale = document.createElement("a");
    stale.id = EXPORT_LINK_ID;
    document.body.appendChild(stale);

    exportApplicationAsJSONFile(APP_ID);

    expect(stale.isConnected).toBe(false);
    await waitFor(() => expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1));
  });

  homeTest("a refusal of the server is reported with its message and nothing is downloaded", async () => {
    stubApi({ get: { [DETAIL_URL]: { success: false, message: "no access" } } });
    const download = stubDownload();
    const { error } = mountMessages();

    exportApplicationAsJSONFile(APP_ID);

    await waitFor(() => expect(error).toHaveBeenCalledWith(trans("home.exportError", { message: "no access" })));
    expect(download.clicked).toHaveLength(0);
    expect(download.blobs).toHaveLength(0);
  });

  homeTest("a failed request is reported as well", async () => {
    stubApi({ get: { [DETAIL_URL]: failure(axiosError(BAD_GATEWAY, { success: false })) } });
    const download = stubDownload();
    const { error } = mountMessages();

    exportApplicationAsJSONFile(APP_ID);

    await waitFor(() => expect(error).toHaveBeenCalledTimes(1));
    expect(download.clicked).toHaveLength(0);
  });
});

describe("AppImport", () => {
  const file = (content: string, name = "Imported app.json") => new File([content], name, { type: "application/json" });
  const exported = (extra: Record<string, unknown> = {}) =>
    JSON.stringify({ applicationInfo: { name: "Original", applicationType: AppTypeEnum.Module }, applicationDSL: DSL, ...extra });
  const CREATED = { success: true, data: { applicationInfoView: { applicationId: "new-1" } } };

  async function importFile(chosen: File, options: { route?: string; path?: string } = {}) {
    const user = setupUser();
    const rendered = renderHome(
      <AppImport orgId="org-9">
        <button>Import</button>
      </AppImport>,
      options
    );
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input).toHaveAttribute("accept", ".json");
    expect(input).not.toHaveAttribute("multiple");
    await user.upload(input, chosen);
    return rendered;
  }

  homeTest("creates the app from the file in the workspace with the file name, then opens it in the editor", async () => {
    const http = stubApi({ post: { [CREATE_URL]: CREATED } });
    const { push } = spyHistory();
    const { messages } = await importFile(file(exported()));

    await waitFor(() => expect(push).toHaveBeenCalledWith(APPLICATION_VIEW_URL("new-1", "edit")));
    expect(http.callsTo("post", CREATE_URL)[0].body).toEqual({
      name: "Imported app",
      orgId: "org-9",
      applicationType: AppTypeEnum.Module,
      editingApplicationDSL: DSL,
      folderId: undefined,
    });
    expect(messages.success).toHaveBeenCalledWith(trans("home.importSuccess"));
  });

  homeTest("inside a folder the new app is created in that folder", async () => {
    const http = stubApi({ post: { [CREATE_URL]: CREATED } });
    const { push } = spyHistory();
    await importFile(file(exported()), { route: "/folder/f-7", path: "/folder/:folderId" });
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(http.callsTo("post", CREATE_URL)[0].body).toMatchObject({ folderId: "f-7" });
  });

  homeTest("a file with nothing before its extension takes the name stored in the file", async () => {
    const http = stubApi({ post: { [CREATE_URL]: CREATED } });
    spyHistory();
    await importFile(file(exported(), ".json"));
    await waitFor(() => expect(http.callsTo("post", CREATE_URL)).toHaveLength(1));
    expect(http.callsTo("post", CREATE_URL)[0].body).toMatchObject({ name: "Original" });
  });

  homeTest("a name with dots keeps everything before the last extension", async () => {
    const http = stubApi({ post: { [CREATE_URL]: CREATED } });
    spyHistory();
    await importFile(file(exported(), "report.v2.final.json"));
    await waitFor(() => expect(http.callsTo("post", CREATE_URL)).toHaveLength(1));
    expect(http.callsTo("post", CREATE_URL)[0].body).toMatchObject({ name: "report.v2.final" });
  });

  test.each([
    ["a module", { compType: "module" }, AppTypeEnum.Module],
    ["a navigation layout", { compType: "nav" }, AppTypeEnum.NavLayout],
    ["any other layout", { compType: "normal" }, AppTypeEnum.Application],
    ["a file without a layout", undefined, AppTypeEnum.Application],
  ])("the type of %s is taken from the layout when the file names no type", async (_label, ui, expectedType) => {
    const http = stubApi({ post: { [CREATE_URL]: CREATED } });
    spyHistory();
    const content = JSON.stringify({ applicationInfo: { name: "x" }, applicationDSL: ui ? { ui } : {} });
    await importFile(file(content));
    await waitFor(() => expect(http.callsTo("post", CREATE_URL)).toHaveLength(1));
    expect(http.callsTo("post", CREATE_URL)[0].body).toMatchObject({ applicationType: expectedType });
  }, HOME_TEST_TIMEOUT_MS);

  homeTest("a file that is not JSON is refused with the parser's message and sends nothing", async () => {
    const http = stubApi({});
    const { messages } = await importFile(file("{ not json"));
    await waitFor(() => expect(messages.error).toHaveBeenCalledTimes(1));
    expect(messages.error.mock.calls[0][0]).toMatch(/^Import error, /);
    expect(http.calls()).toHaveLength(0);
  });

  homeTest("a JSON file without the application part is a format error", async () => {
    const http = stubApi({});
    const { messages } = await importFile(file(JSON.stringify({ applicationInfo: {} })));
    await waitFor(() => expect(messages.error).toHaveBeenCalledWith(trans("home.importError", { message: trans("home.fileFormatError") })));
    expect(http.calls()).toHaveLength(0);
  });

  homeTest("an empty file is an upload error", async () => {
    const http = stubApi({});
    const { messages } = await importFile(file(""));
    await waitFor(() => expect(messages.error).toHaveBeenCalledWith(trans("home.importError", { message: trans("home.fileUploadError") })));
    expect(http.calls()).toHaveLength(0);
  });

  homeTest("a refusal of the server is reported with its message and the editor is not opened", async () => {
    stubApi({ post: { [CREATE_URL]: { success: false, message: "quota reached" } } });
    const { push } = spyHistory();
    const { messages } = await importFile(file(exported()));
    await waitFor(() => expect(messages.error).toHaveBeenCalledWith(trans("home.importError", { message: "quota reached" })));
    expect(messages.success).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });
});
