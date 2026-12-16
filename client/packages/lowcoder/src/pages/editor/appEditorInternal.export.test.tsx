import "comps/queries/queryComp";
import { act, fireEvent, render, screen } from "@testing-library/react";
import React, { useContext } from "react";
import { AppTypeEnum } from "constants/applicationConstants";
import { ExternalEditorContext } from "util/context/ExternalEditorContext";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";
import { setLocationPath } from "test/editorShell/editorShell.test.helpers";

const mockDispatch = jest.fn();
let mockIsPublicApp = true;
jest.mock("react-redux", () => ({
  ...jest.requireActual("react-redux"),
  useDispatch: () => mockDispatch,
  useSelector: (selector: any) => selector(),
}));
const mockExternalState = {};
const mockUser = { uiLanguage: "en" };
jest.mock("redux/selectors/configSelectors", () => ({ getExternalEditorState: () => mockExternalState }));
jest.mock("@lowcoder-ee/redux/selectors/applicationSelector", () => ({ isPublicApplication: () => mockIsPublicApp }));
jest.mock("redux/selectors/usersSelectors", () => ({ getCurrentUser: () => mockUser }));
jest.mock("util/hooks", () => ({ useUserViewMode: () => false }));
jest.mock("pages/editor/editorSkeletonView", () => ({ __esModule: true, default: () => <div data-testid="skeleton" /> }));

const { AppEditorInternalView } = require("pages/editor/appEditorInternal");

const APP_ID = "app-export-1";
const DSL = { ui: { items: { button1: {} } } };
const EXPORT_BUTTON = "export-public-app";
const ADMIN_PATH = "/apps/app-export-1/admin";
const EXPORT_LINK_ID = "t--export-app-link";
const OBJECT_URL = "blob:test-export";

function ExportTrigger() {
  const context = useContext(ExternalEditorContext);
  return (
    <button data-testid={EXPORT_BUTTON} disabled={!context.exportPublicAppToJson} onClick={() => context.exportPublicAppToJson?.()}>
      export
    </button>
  );
}

const fakeComp = (json: unknown) => ({ preloaded: true, toJsonValue: () => json, getView: () => <ExportTrigger /> });
const instance = (comp: any) => ({ comp, history: undefined, appId: APP_ID });

function mount(compInstance: any, loading = false) {
  return render(
    <AppEditorInternalView
      readOnly={false}
      blockEditing={false}
      appInfo={{ id: APP_ID, appType: AppTypeEnum.Application } as any}
      loading={loading}
      compInstance={compInstance}
    />
  );
}

function readBlob(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

/** What the page "downloaded": jsdom neither creates object URLs nor follows a download link. */
function captureDownloads() {
  const blobs: Blob[] = [];
  const downloads: { name: string; href: string; connected: boolean }[] = [];
  const revoked: string[] = [];
  restoreProperty(URL, "createObjectURL", Object.getOwnPropertyDescriptor(URL, "createObjectURL"));
  restoreProperty(URL, "revokeObjectURL", Object.getOwnPropertyDescriptor(URL, "revokeObjectURL"));
  URL.createObjectURL = ((blob: Blob) => {
    blobs.push(blob);
    return OBJECT_URL;
  }) as any;
  URL.revokeObjectURL = ((url: string) => {
    revoked.push(url);
  }) as any;
  const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push({ name: this.download, href: this.href, connected: this.isConnected });
  });
  registerRestorer(() => click.mockRestore());
  return { blobs, downloads, revoked };
}

beforeEach(() => {
  mockDispatch.mockClear();
  mockIsPublicApp = true;
});

describe("exporting the public app", () => {
  it("downloads the DSL of the app as a JSON file named after the time, and cleans up afterwards", async () => {
    const captured = captureDownloads();
    mount(instance(fakeComp(DSL)));
    fireEvent.click(await screen.findByTestId(EXPORT_BUTTON));
    expect(captured.downloads).toHaveLength(1);
    expect(captured.downloads[0].name).toMatch(/^test_app_\d+\.json$/);
    expect(captured.downloads[0].href).toBe(OBJECT_URL);
    expect(captured.downloads[0].connected).toBe(true);
    const exported = JSON.parse(await readBlob(captured.blobs[0]));
    expect(exported.applicationDSL).toEqual(DSL);
    expect(exported.applicationInfo).toMatchObject({ name: "Test App", applicationType: AppTypeEnum.Application });
    expect(captured.blobs[0].type).toBe("application/json");
    expect(captured.revoked).toEqual([OBJECT_URL]);
    expect(document.getElementById(EXPORT_LINK_ID)).not.toBeInTheDocument();
  });

  it("downloads nothing when the app has no content", () => {
    const captured = captureDownloads();
    mount(instance(fakeComp(undefined)));
    fireEvent.click(screen.getByTestId(EXPORT_BUTTON));
    expect(captured.downloads).toHaveLength(0);
    expect(captured.blobs).toHaveLength(0);
  });

  it("offers the export only for the public application", () => {
    mockIsPublicApp = false;
    mount(instance(fakeComp(DSL)));
    expect(screen.getByTestId(EXPORT_BUTTON)).toBeDisabled();
  });

  it("removes the link and gives the object URL back even when the download fails, and lets the error through", () => {
    const captured = captureDownloads();
    (HTMLAnchorElement.prototype.click as jest.Mock).mockImplementation(() => {
      throw new Error("download blocked");
    });
    let exportApp: (() => void) | undefined;
    function Capture() {
      exportApp = useContext(ExternalEditorContext).exportPublicAppToJson;
      return null;
    }
    mount(instance({ preloaded: true, toJsonValue: () => DSL, getView: () => <Capture /> }));
    expect(() => exportApp!()).toThrow("download blocked");
    expect(captured.revoked).toEqual([OBJECT_URL]);
    expect(document.getElementById(EXPORT_LINK_ID)).not.toBeInTheDocument();
  });
});

describe("the admin view of the editor", () => {
  const atPath = setLocationPath;

  it("shows an empty page instead of the skeleton while the app loads", () => {
    atPath(ADMIN_PATH);
    const { container } = mount(undefined);
    expect(screen.queryByTestId("skeleton")).not.toBeInTheDocument();
    expect(container.firstElementChild?.tagName).toBe("DIV");
    expect(container.firstElementChild?.childElementCount).toBe(0);
  });

  it("shows the skeleton while the app loads anywhere else", () => {
    atPath("/apps/app-export-1/edit");
    mount(undefined);
    expect(screen.getByTestId("skeleton")).toBeInTheDocument();
  });

  it("hides the header of the editor for the admin view", async () => {
    atPath(ADMIN_PATH);
    let hideHeader: boolean | undefined;
    function Probe() {
      hideHeader = useContext(ExternalEditorContext).hideHeader;
      return null;
    }
    mount(instance({ preloaded: true, toJsonValue: () => DSL, getView: () => <Probe /> }));
    await act(async () => undefined);
    expect(hideHeader).toBe(true);
  });

  it("keeps the skeleton while the app is still being loaded by the page", () => {
    atPath("/apps/app-export-1/edit");
    mount(instance(fakeComp(DSL)), true);
    expect(screen.getByTestId("skeleton")).toBeInTheDocument();
  });
});
