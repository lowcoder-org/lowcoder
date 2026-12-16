import { screen } from "@testing-library/react";
import { AppTypeEnum } from "constants/applicationConstants";
import { PUBLIC_APP_ID } from "constants/publicApp";
import { ALL_APPLICATIONS_URL, APPLICATION_VIEW_URL, AUTH_LOGIN_URL } from "constants/routesURL";
import { trans } from "i18n";
import { EditorContext, EditorState } from "comps/editorState";
import { createEditorStore, EditorStoreApi, EditorStoreProvider } from "comps/editorStore";
import history from "util/history";
import { buildMaterialPreviewURL } from "util/materialUtils";
import { stubMatchMedia } from "test/browser.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { ORG_ID, renderAppPageWithActions, signedInUser, userState, USER_NAME } from "test/pagesMisc/pagesMisc.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { HeaderProfile, PreviewHeader } from "./previewHeader";
import { SHARE_TITLE } from "constants/apiConstants";

// other pages with their own suites: the settings modal and the permission dialog only need to be shown or hidden here
jest.mock("pages/setting/profile", () => ({
  __esModule: true,
  default: () => <div data-testid="profile-setting-modal" />,
}));
jest.mock("components/PermissionDialog/AppPermissionDialog", () => ({
  AppPermissionDialog: (props: { applicationId: string; visible: boolean; onVisibleChange: (v: boolean) => void }) => (
    <div data-testid="permission-dialog" data-visible={String(props.visible)} data-app={props.applicationId}>
      <button onClick={() => props.onVisibleChange(false)}>close permissions</button>
    </div>
  ),
}));

const HEADER_TIMEOUT = 20000;
const APP_ID = "app-1";
const APP_NAME = "Sales dashboard";
const ROUTE_PATH = "/apps/:applicationId/:viewMode";
const PREVIEW_ROUTE = `/apps/${APP_ID}/preview`;
const MARKETPLACE_ROUTE = `/apps/${APP_ID}/view_marketplace`;
const TEMPLATE_ID = "tpl-5";
const LOGO = "https://cdn.example.com/brand.png";
const HEADER_COLOR = "rgb(10, 20, 30)";
// the order of the options of the device switch
const DEVICE_TYPES = ["mobile", "tablet", "desktop"];
const CLOUD_LOGIN_URL = "https://app.lowcoder.cloud/user/auth/login";

const appMeta = (overrides: Record<string, unknown> = {}) => ({
  applicationId: APP_ID,
  orgId: ORG_ID,
  name: APP_NAME,
  applicationType: AppTypeEnum.Application,
  role: "owner",
  ...overrides,
});

let windowOpen: jest.SpyInstance;

beforeEach(() => {
  stubMatchMedia(false);
  stubApi({});
  windowOpen = jest.spyOn(window, "open").mockImplementation(() => null);
  registerRestorer(() => windowOpen.mockRestore());
  history.replace("/start");
  registerRestorer(() => history.replace("/"));
});

type RenderOptions = {
  route?: string;
  application?: Record<string, unknown> | null;
  adminRole?: boolean;
  user?: ReturnType<typeof signedInUser>;
  templateId?: string;
  branding?: Record<string, unknown>;
  workspaceBranding?: Record<string, unknown>;
  fetchingUser?: boolean;
};

function renderPreview(options: RenderOptions = {}) {
  const user = options.user ?? signedInUser({ orgRoleMap: new Map([[ORG_ID, options.adminRole === false ? "member" : "admin"]]) });
  const application = options.application === null ? undefined : options.application ?? appMeta();
  const editorStore: EditorStoreApi = createEditorStore();
  const editorState = new EditorState({} as any, jest.fn(), true, editorStore);
  const base = userState(user, {
    ui: {
      application: { currentApplication: application, templateId: options.templateId },
      enterprise: { globalBranding: options.branding ? { config_set: options.branding } : undefined, workspaceBranding: options.workspaceBranding },
    },
  } as any);
  if (options.fetchingUser) {
    (base.ui as any).users.loadingStates.fetchingUser = true;
  }
  const rendered = renderAppPageWithActions(
    <EditorStoreProvider store={editorStore}>
      <EditorContext.Provider value={editorState}>
        <PreviewHeader />
      </EditorContext.Provider>
    </EditorStoreProvider>,
    { route: options.route ?? PREVIEW_ROUTE, path: ROUTE_PATH, preloadedState: base }
  );
  return { ...rendered, editorStore, user };
}

describe("PreviewHeader", () => {
  describe("start", () => {
    it(
      "shows the application name as a plain title in the preview and the logo leads to the application list",
      async () => {
        const user = setupUser();
        const { container } = renderPreview();
        expect(screen.getByText(APP_NAME)).toBeInTheDocument();
        expect(container.querySelector(".taco-edit-text-body")).toBeNull();

        await user.click(container.querySelector("header a") as HTMLElement);

        expect(history.location.pathname).toBe(ALL_APPLICATIONS_URL);
      },
      HEADER_TIMEOUT
    );

    it(
      "keeps the user on the page when the logo of the public application is clicked",
      async () => {
        const user = setupUser();
        const { container } = renderPreview({ application: appMeta({ applicationId: PUBLIC_APP_ID }) });

        await user.click(container.querySelector("header a") as HTMLElement);

        expect(history.location.pathname).toBe("/start");
      },
      HEADER_TIMEOUT
    );

    it(
      "shows the name menu instead of the title in the marketplace view",
      () => {
        const { container } = renderPreview({ route: MARKETPLACE_ROUTE });
        expect(container.querySelector(".taco-edit-text-body")).not.toBeNull();
        expect(screen.getByText(APP_NAME)).toBeInTheDocument();
      },
      HEADER_TIMEOUT
    );

    it(
      "uses the logo of the global branding as it is and its header color for the title",
      () => {
        const { container } = renderPreview({ branding: { logo: LOGO, appHeaderColor: HEADER_COLOR } });
        expect(container.querySelector(`img[src="${LOGO}"]`)).not.toBeNull();
        expect(container.querySelector("header")).toHaveStyle({ backgroundColor: HEADER_COLOR });
      },
      HEADER_TIMEOUT
    );

    it(
      "builds the logo url of a workspace branding from the material id",
      () => {
        const { container } = renderPreview({ workspaceBranding: { orgId: ORG_ID, config_set: { logo: "material-1" } } });
        expect(container.querySelector(`img[src="${buildMaterialPreviewURL("material-1")}"]`)).not.toBeNull();
      },
      HEADER_TIMEOUT
    );
  });

  describe("end", () => {
    it(
      "offers share, edit and the profile to the owner of the application",
      async () => {
        const user = setupUser();
        renderPreview();
        expect(screen.getByTestId("permission-dialog")).toHaveAttribute("data-visible", "false");

        await user.click(screen.getByRole("button", { name: SHARE_TITLE }));
        expect(screen.getByTestId("permission-dialog")).toHaveAttribute("data-visible", "true");
        await user.click(screen.getByText("close permissions"));
        expect(screen.getByTestId("permission-dialog")).toHaveAttribute("data-visible", "false");

        await user.click(screen.getByRole("button", { name: new RegExp(trans("edit")) }));
        expect(windowOpen).toHaveBeenCalledWith(APPLICATION_VIEW_URL(APP_ID, "edit"));
        expect(screen.getByTitle(USER_NAME)).toBeInTheDocument();
      },
      HEADER_TIMEOUT
    );

    it(
      "offers neither share nor edit to somebody who cannot edit",
      () => {
        renderPreview({ adminRole: false, application: appMeta({ role: "viewer" }) });
        expect(screen.queryByRole("button", { name: SHARE_TITLE })).toBeNull();
        expect(screen.queryByRole("button", { name: new RegExp(trans("edit")) })).toBeNull();
        expect(screen.queryByTestId("permission-dialog")).toBeNull();
      },
      HEADER_TIMEOUT
    );

    it(
      "lets an editor who cannot manage the application edit but not share it",
      () => {
        renderPreview({ adminRole: false, application: appMeta({ role: "editor" }) });
        expect(screen.queryByRole("button", { name: SHARE_TITLE })).toBeNull();
        expect(screen.getByRole("button", { name: new RegExp(trans("edit")) })).toBeInTheDocument();
      },
      HEADER_TIMEOUT
    );

    it(
      "offers neither share nor edit on the public application",
      () => {
        renderPreview({ application: appMeta({ applicationId: PUBLIC_APP_ID }) });
        expect(screen.queryByRole("button", { name: SHARE_TITLE })).toBeNull();
        expect(screen.queryByRole("button", { name: new RegExp(trans("edit")) })).toBeNull();
      },
      HEADER_TIMEOUT
    );

    it(
      "opens the clone url of the template for a template preview",
      async () => {
        const user = setupUser();
        renderPreview({ templateId: TEMPLATE_ID });

        await user.click(screen.getByRole("button", { name: trans("header.clone") }));

        expect(windowOpen).toHaveBeenCalledWith(trans("template.cloneUrl") + TEMPLATE_ID);
      },
      HEADER_TIMEOUT
    );

    it(
      "shows no clone button without a template",
      () => {
        renderPreview();
        expect(screen.queryByRole("button", { name: trans("header.clone") })).toBeNull();
      },
      HEADER_TIMEOUT
    );
  });

  describe("device switch", () => {
    it(
      "starts on desktop without an orientation switch",
      () => {
        const { container } = renderPreview();
        const items = Array.from(container.querySelectorAll(".ant-segmented-item"));
        expect(items).toHaveLength(DEVICE_TYPES.length);
        expect(items.map((item) => item.classList.contains("ant-segmented-item-selected"))).toEqual([false, false, true]);
        expect(screen.queryByText("Portrait")).toBeNull();
      },
      HEADER_TIMEOUT
    );

    it(
      "changes the device type of the editor and then offers the orientation",
      async () => {
        const user = setupUser();
        const { editorStore, container } = renderPreview();

        await user.click(container.querySelectorAll(".ant-segmented-item")[DEVICE_TYPES.indexOf("tablet")] as HTMLElement);

        expect(editorStore.getState().deviceType).toBe("tablet");
        expect(await screen.findByText("Portrait")).toBeInTheDocument();

        await user.click(screen.getByText("Landscape"));

        expect(editorStore.getState().deviceOrientation).toBe("landscape");
      },
      HEADER_TIMEOUT
    );

    it(
      "has no device switch on the public application",
      () => {
        const { container } = renderPreview({ application: appMeta({ applicationId: PUBLIC_APP_ID }) });
        expect(container.querySelectorAll(".ant-segmented-item")).toHaveLength(0);
      },
      HEADER_TIMEOUT
    );
  });
});

describe("HeaderProfile (preview)", () => {
  function renderProfile(options: { anonymous?: boolean; templateId?: string; publicApp?: boolean; fetching?: boolean }) {
    const user = signedInUser({ isAnonymous: Boolean(options.anonymous) });
    const state = userState(user, {
      ui: {
        application: {
          currentApplication: options.publicApp ? { applicationId: PUBLIC_APP_ID } : undefined,
          templateId: options.templateId,
        },
      },
    } as any);
    if (options.fetching) {
      (state.ui as any).users.loadingStates.fetchingUser = true;
    }
    return renderAppPageWithActions(<HeaderProfile user={user} />, { preloadedState: state });
  }

  it(
    "shows a skeleton while the user is loading",
    () => {
      const { container } = renderProfile({ fetching: true });
      expect(container.querySelector(".ant-skeleton-avatar")).not.toBeNull();
    },
    HEADER_TIMEOUT
  );

  it(
    "sends an anonymous visitor to the login page",
    async () => {
      const user = setupUser();
      renderProfile({ anonymous: true });

      await user.click(screen.getByRole("button", { name: trans("userAuth.login") }));

      expect(history.location.pathname).toBe(AUTH_LOGIN_URL);
      expect(windowOpen).not.toHaveBeenCalled();
    },
    HEADER_TIMEOUT
  );

  it(
    "opens the cloud login for an anonymous visitor of the public application",
    async () => {
      const user = setupUser();
      renderProfile({ anonymous: true, publicApp: true });

      await user.click(screen.getByRole("button", { name: trans("userAuth.login") }));

      expect(windowOpen).toHaveBeenCalledWith(CLOUD_LOGIN_URL);
      expect(history.location.pathname).toBe("/start");
    },
    HEADER_TIMEOUT
  );

  it(
    "shows nothing for an anonymous visitor of a template",
    () => {
      renderProfile({ anonymous: true, templateId: TEMPLATE_ID });
      expect(screen.queryByRole("button", { name: trans("userAuth.login") })).toBeNull();
    },
    HEADER_TIMEOUT
  );

  it(
    "shows the avatar of a signed in user",
    () => {
      renderProfile({});
      expect(screen.getByTitle(USER_NAME)).toBeInTheDocument();
    },
    HEADER_TIMEOUT
  );
});
