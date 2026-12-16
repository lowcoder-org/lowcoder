import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { AppTypeEnum } from "constants/applicationConstants";
import { PUBLIC_APP_ID } from "constants/publicApp";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { ALL_APPLICATIONS_URL, AUTH_LOGIN_URL, APPLICATION_VIEW_URL } from "constants/routesURL";
import { trans } from "i18n";
import UserApi from "api/userApi";
import { ExternalEditorContext } from "util/context/ExternalEditorContext";
import history from "util/history";
import { buildMaterialPreviewURL } from "util/materialUtils";
import { useEditorLayoutStore } from "pages/editor/editorLayoutStore";
import { stubMatchMedia } from "test/browser.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { ORG_ID, renderAppPageWithActions, signedInUser, userState, USER_NAME } from "test/pagesMisc/pagesMisc.test.helpers";
import { registerRestorer, restoreLocalStorageItem } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import Header, { AppHeader } from "./header";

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
const ROUTE = `/apps/${APP_ID}/edit`;
const ROUTE_PATH = "/apps/:applicationId/edit";
const LOGO = "https://cdn.example.com/brand.png";
const HEADER_COLOR = "rgb(10, 20, 30)";
const INITIAL_LAYOUT = useEditorLayoutStore.getState();
const EDITING_USER_ID = "user-editing";
const EDITING_EMAIL = "editor@example.com";
const COUNTDOWN_MS = 3 * 60 * 1000;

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
  windowOpen = jest.spyOn(window, "open").mockImplementation(() => null);
  registerRestorer(() => windowOpen.mockRestore());
  history.replace("/start");
  registerRestorer(() => history.replace("/"));
  restoreLocalStorageItem("editor_panel_status");
  useEditorLayoutStore.setState(INITIAL_LAYOUT, true);
  registerRestorer(() => useEditorLayoutStore.setState(INITIAL_LAYOUT, true));
});

type RenderOptions = {
  application?: Record<string, unknown> | null;
  adminRole?: boolean;
  user?: ReturnType<typeof signedInUser>;
  snapshot?: Record<string, unknown>;
  branding?: Record<string, unknown>;
  workspaceBranding?: Record<string, unknown>;
  context?: Record<string, unknown>;
  fetchingUser?: boolean;
  editorModeStatus?: "layout" | "logic" | "both";
  toggleEditorModeStatus?: jest.Mock;
  api?: Parameters<typeof stubApi>[0];
};

function renderHeader(options: RenderOptions = {}) {
  const user =
    options.user ?? signedInUser({ orgRoleMap: new Map([[ORG_ID, options.adminRole === false ? "member" : "admin"]]) });
  const application = options.application === null ? undefined : options.application ?? appMeta();
  const toggleEditorModeStatus = options.toggleEditorModeStatus ?? jest.fn();
  const api = stubApi(options.api ?? {});
  const base = userState(user, {
    ui: {
      application: { currentApplication: application },
      appSnapshot: options.snapshot ?? { showAppSnapshot: false },
      enterprise: { globalBranding: options.branding ? { config_set: options.branding } : undefined, workspaceBranding: options.workspaceBranding },
    },
  } as any);
  if (options.fetchingUser) {
    (base.ui as any).users.loadingStates.fetchingUser = true;
  }
  const rendered = renderAppPageWithActions(
    <ExternalEditorContext.Provider value={{ applicationId: APP_ID, appType: AppTypeEnum.Application, ...(options.context as object) }}>
      <Header editorModeStatus={options.editorModeStatus ?? "both"} toggleEditorModeStatus={toggleEditorModeStatus} />
    </ExternalEditorContext.Provider>,
    { route: ROUTE, path: ROUTE_PATH, preloadedState: base }
  );
  return { ...rendered, api, toggleEditorModeStatus, user };
}

describe("Header (editor)", () => {
  describe("start", () => {
    it(
      "shows the name of the application and the default logo that leads to the application list",
      async () => {
        const user = setupUser();
        renderHeader();
        expect(screen.getByText(APP_NAME)).toBeInTheDocument();
        expect(screen.getByText("logo-with-name-home.svg")).toBeInTheDocument();

        await user.click(screen.getByText("logo-with-name-home.svg"));

        expect(history.location.pathname).toBe(ALL_APPLICATIONS_URL);
      },
      HEADER_TIMEOUT
    );

    it(
      "shows the logo of the global branding as it is and its header color",
      () => {
        const { container } = renderHeader({ branding: { logo: LOGO, appHeaderColor: HEADER_COLOR } });
        expect(container.querySelector(`img[src="${LOGO}"]`)).not.toBeNull();
        expect(container.querySelector("header")).toHaveStyle({ backgroundColor: HEADER_COLOR });
      },
      HEADER_TIMEOUT
    );

    it(
      "builds the logo url of a workspace branding from the material id",
      () => {
        const { container } = renderHeader({ workspaceBranding: { orgId: ORG_ID, config_set: { logo: "material-1" } } });
        expect(container.querySelector(`img[src="${buildMaterialPreviewURL("material-1")}"]`)).not.toBeNull();
      },
      HEADER_TIMEOUT
    );
  });

  describe("rename", () => {
    async function startRename(user: ReturnType<typeof setupUser>) {
      await user.click(screen.getByText(APP_NAME));
      await user.click(await screen.findByText(trans("header.editName")));
    }

    it(
      "dispatches the new name of the application when it is confirmed with enter",
      async () => {
        const user = setupUser();
        const { actionsOfType } = renderHeader();
        await startRename(user);
        const input = await screen.findByDisplayValue(APP_NAME);

        await user.clear(input);
        await user.type(input, "Renamed{Enter}");

        expect(actionsOfType(ReduxActionTypes.UPDATE_APPLICATION_META)).toEqual([
          { type: ReduxActionTypes.UPDATE_APPLICATION_META, payload: { applicationId: APP_ID, name: "Renamed" } },
        ]);
      },
      HEADER_TIMEOUT
    );

    it(
      "warns and dispatches nothing when the new name is blank",
      async () => {
        const user = setupUser();
        const { actionsOfType } = renderHeader();
        await startRename(user);
        const input = await screen.findByDisplayValue(APP_NAME);

        await user.clear(input);
        await user.type(input, "   {Enter}");

        expect(await screen.findByText(trans("header.nameCheckMessage"))).toBeInTheDocument();
        expect(actionsOfType(ReduxActionTypes.UPDATE_APPLICATION_META)).toEqual([]);
      },
      HEADER_TIMEOUT
    );
  });

  describe("rename of a module", () => {
    it(
      "shows the module icon in front of the name that is edited",
      async () => {
        const user = setupUser();
        renderHeader({ context: { appType: AppTypeEnum.Module } });
        await user.click(screen.getByText(APP_NAME));
        await user.click(await screen.findByText(trans("header.editName")));
        await screen.findByDisplayValue(APP_NAME);

        expect(screen.getByText("module-m.svg", { selector: "svg" })).toBeInTheDocument();
      },
      HEADER_TIMEOUT
    );

    it(
      "shrinks the edit field to its content when a snapshot is shown while the name is edited",
      async () => {
        const user = setupUser();
        const { store } = renderHeader();
        await user.click(screen.getByText(APP_NAME));
        await user.click(await screen.findByText(trans("header.editName")));
        const input = await screen.findByDisplayValue(APP_NAME);
        expect(input).not.toHaveStyle({ maxWidth: "fit-content" });

        act(() => {
          store.dispatch({ type: ReduxActionTypes.SET_SHOW_APP_SNAPSHOT, payload: { show: true } });
        });

        expect(await screen.findByText(trans("header.viewOnly"))).toBeInTheDocument();
        expect(screen.getByDisplayValue(APP_NAME)).toHaveStyle({ maxWidth: "fit-content" });
      },
      HEADER_TIMEOUT
    );
  });

  describe("editor mode and panels", () => {
    it(
      "marks the current editor mode and reports another one",
      async () => {
        const user = setupUser();
        const { toggleEditorModeStatus } = renderHeader({ editorModeStatus: "logic" });
        expect(screen.getByRole("radio", { name: trans("header.editorMode_logic") })).toBeChecked();
        expect(screen.getByRole("radio", { name: trans("header.editorMode_layout") })).not.toBeChecked();

        await user.click(screen.getByText(trans("header.editorMode_layout")));

        expect(toggleEditorModeStatus).toHaveBeenCalledTimes(1);
        expect(toggleEditorModeStatus).toHaveBeenCalledWith("layout");
      },
      HEADER_TIMEOUT
    );

    it.each([
      ["left", "icon-ShowLeft.svg"],
      ["bottom", "icon-ShowMiddle.svg"],
      ["right", "icon-ShowRight.svg"],
    ] as const)(
      "toggles the %s panel when its icon is clicked",
      async (panel, iconText) => {
        const user = setupUser();
        renderHeader();
        expect(useEditorLayoutStore.getState().panelStatus[panel]).toBe(true);

        await user.click(screen.getByText(iconText));

        expect(useEditorLayoutStore.getState().panelStatus).toEqual({ left: true, bottom: true, right: true, [panel]: false });
        expect(JSON.parse(localStorage.getItem("editor_panel_status") as string)[panel]).toBe(false);
      },
      HEADER_TIMEOUT
    );
  });

  describe("end", () => {
    it(
      "opens the preview of the application in a new window",
      async () => {
        const user = setupUser();
        renderHeader();

        await user.click(screen.getByRole("button", { name: trans("header.preview") }));

        expect(windowOpen).toHaveBeenCalledWith(APPLICATION_VIEW_URL(APP_ID, "preview"));
      },
      HEADER_TIMEOUT
    );

    it(
      "shows the publish button to somebody who manages the application and opens its permission dialog",
      async () => {
        const user = setupUser();
        renderHeader();
        const dialog = screen.getByTestId("permission-dialog");
        expect(dialog).toHaveAttribute("data-visible", "false");
        expect(dialog).toHaveAttribute("data-app", APP_ID);

        await user.click(screen.getByRole("button", { name: trans("header.deploy") }));
        expect(screen.getByTestId("permission-dialog")).toHaveAttribute("data-visible", "true");

        await user.click(screen.getByText("close permissions"));
        expect(screen.getByTestId("permission-dialog")).toHaveAttribute("data-visible", "false");
      },
      HEADER_TIMEOUT
    );

    it(
      "offers no publish button to somebody who cannot manage the application",
      () => {
        renderHeader({ adminRole: false, application: appMeta({ role: "viewer" }) });
        expect(screen.queryByRole("button", { name: trans("header.deploy") })).toBeNull();
      },
      HEADER_TIMEOUT
    );

    it(
      "has no permission dialog for the public application",
      () => {
        renderHeader({ application: appMeta({ applicationId: PUBLIC_APP_ID }) });
        expect(screen.queryByTestId("permission-dialog")).toBeNull();
      },
      HEADER_TIMEOUT
    );

    it(
      "shows the history of the application through the pack up menu",
      async () => {
        const user = setupUser();
        const { actionsOfType, container } = renderHeader();
        const packUp = container.querySelector(".cypress-header-dropdown") as HTMLElement;

        await user.click(packUp);
        await user.click(await screen.findByText(trans("header.snapshot")));

        expect(actionsOfType(ReduxActionTypes.SET_SHOW_APP_SNAPSHOT)).toEqual([
          { type: ReduxActionTypes.SET_SHOW_APP_SNAPSHOT, payload: { show: true } },
        ]);
      },
      HEADER_TIMEOUT
    );
  });

  describe("profile", () => {
    it(
      "shows a login button for an anonymous visitor",
      async () => {
        const user = setupUser();
        renderHeader({ user: signedInUser({ isAnonymous: true }) });

        await user.click(screen.getByRole("button", { name: trans("userAuth.login") }));

        expect(history.location.pathname).toBe(AUTH_LOGIN_URL);
      },
      HEADER_TIMEOUT
    );

    it(
      "shows a skeleton while the user is loading",
      () => {
        const { container } = renderHeader({ fetchingUser: true });
        expect(container.querySelector(".ant-skeleton-avatar")).not.toBeNull();
        expect(screen.queryByTitle(USER_NAME)).toBeNull();
      },
      HEADER_TIMEOUT
    );

    it(
      "shows the avatar of a signed in user",
      () => {
        renderHeader();
        expect(screen.getByTitle(USER_NAME)).toBeInTheDocument();
      },
      HEADER_TIMEOUT
    );
  });

  describe("snapshot view", () => {
    const SNAPSHOT_TIME = new Date("2026-05-04T10:30:00").getTime();
    const snapshotState = (selected: boolean) => ({
      showAppSnapshot: true,
      appSnapshots: [{ snapshotId: "snap-1", createTime: SNAPSHOT_TIME }],
      selectedSnapshotId: selected ? "snap-1" : "",
      isSelectedSnapshotIdArchived: true,
    });

    it(
      "labels the view and shows only the profile at the end",
      () => {
        renderHeader({ snapshot: snapshotState(true) });
        expect(screen.getByText(trans("header.viewOnly"))).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: trans("header.preview") })).toBeNull();
        expect(screen.queryByRole("button", { name: trans("header.deploy") })).toBeNull();
        expect(screen.getByTitle(USER_NAME)).toBeInTheDocument();
      },
      HEADER_TIMEOUT
    );

    it(
      "disables restoring until a snapshot is selected",
      () => {
        renderHeader({ snapshot: snapshotState(false) });
        expect(screen.getByRole("button", { name: trans("header.recoverAppSnapshotMessage") })).toBeDisabled();
      },
      HEADER_TIMEOUT
    );

    it(
      "restores the selected snapshot after a confirmation that names its time",
      async () => {
        const user = setupUser();
        const { actionsOfType } = renderHeader({ snapshot: snapshotState(true) });

        await user.click(screen.getByRole("button", { name: trans("header.recoverAppSnapshotMessage") }));

        expect(await screen.findByText(trans("header.recoverAppSnapshotContent", { time: "2026-05-04 10:30" }))).toBeInTheDocument();
        expect(actionsOfType(ReduxActionTypes.RECOVER_APP_SNAPSHOT)).toEqual([]);
        await user.click(await screen.findByRole("button", { name: trans("ok") }));

        expect(actionsOfType(ReduxActionTypes.RECOVER_APP_SNAPSHOT)).toEqual([
          {
            type: ReduxActionTypes.RECOVER_APP_SNAPSHOT,
            payload: { applicationId: APP_ID, snapshotId: "snap-1", snapshotCreateTime: SNAPSHOT_TIME, isArchivedSnapshot: true },
          },
        ]);
      },
      HEADER_TIMEOUT
    );

    it(
      "asks for nothing when the application is gone while a snapshot is selected",
      async () => {
        const user = setupUser();
        const { actionsOfType } = renderHeader({ snapshot: snapshotState(true), application: null });

        await user.click(screen.getByRole("button", { name: trans("header.recoverAppSnapshotMessage") }));

        expect(screen.queryByText(trans("header.recoverAppSnapshotContent", { time: "2026-05-04 10:30" }))).toBeNull();
        expect(actionsOfType(ReduxActionTypes.RECOVER_APP_SNAPSHOT)).toEqual([]);
      },
      HEADER_TIMEOUT
    );

    it(
      "leaves the snapshot view when returning to the editor",
      async () => {
        const user = setupUser();
        const { actionsOfType } = renderHeader({ snapshot: snapshotState(true) });

        await user.click(screen.getByRole("button", { name: trans("header.returnEdit") }));

        expect(actionsOfType(ReduxActionTypes.SET_SHOW_APP_SNAPSHOT)).toEqual([
          { type: ReduxActionTypes.SET_SHOW_APP_SNAPSHOT, payload: { show: false } },
        ]);
      },
      HEADER_TIMEOUT
    );
  });

  describe("while somebody else edits the application", () => {
    const blockedContext = (fetchApplication = jest.fn()) => ({ blockEditing: true, fetchApplication });
    const editedApp = () => appMeta({ editingUserId: EDITING_USER_ID });
    const detailUrl = UserApi.userDetailURL(EDITING_USER_ID);

    it(
      "names the editing user in the hint and disables publishing and history",
      async () => {
        const { container } = renderHeader({
          application: editedApp(),
          context: blockedContext(),
          api: { get: { [detailUrl]: { success: true, data: { email: EDITING_EMAIL, name: "Editor" } } } },
        });

        expect(await screen.findByText(`${EDITING_EMAIL} ${trans("header.AppEditingBlockedMessageSnipped")}`)).toBeInTheDocument();
        expect(screen.getByRole("button", { name: trans("header.deploy") })).toBeDisabled();
        expect(container.querySelector(".cypress-header-dropdown")).toBeDisabled();
      },
      HEADER_TIMEOUT
    );

    it(
      "shows no hint when editing is not blocked",
      () => {
        renderHeader({ application: editedApp() });
        expect(screen.queryByText(new RegExp(trans("header.AppEditingBlockedMessageSnipped")))).toBeNull();
      },
      HEADER_TIMEOUT
    );

    it(
      "lets the user check the status again only after the countdown has run out",
      async () => {
        jest.useFakeTimers({ advanceTimers: true });
        registerRestorer(() => jest.useRealTimers());
        const user = setupUser({ fakeTimers: true });
        const fetchApplication = jest.fn();
        renderHeader({
          application: editedApp(),
          context: blockedContext(fetchApplication),
          api: { get: { [detailUrl]: { success: true, data: { email: EDITING_EMAIL, name: "Editor" } } } },
        });
        const hint = await screen.findByText(`${EDITING_EMAIL} ${trans("header.AppEditingBlockedMessageSnipped")}`);

        await user.hover(hint);
        const check = await screen.findByRole("button", { name: new RegExp(trans("header.AppEditingBlockedCheckStatus")) });
        expect(check).toBeDisabled();

        act(() => {
          jest.advanceTimersByTime(COUNTDOWN_MS + 1000);
        });
        await waitFor(() => expect(check).toBeEnabled());
        await user.click(check);

        expect(fetchApplication).toHaveBeenCalledTimes(1);
        await waitFor(() => expect(check).toBeDisabled());
      },
      HEADER_TIMEOUT
    );

    describe("when the lookup of the editing user", () => {
      const somebody = `${trans("header.AppEditingBlockedSomeone")} ${trans("header.AppEditingBlockedMessageSnipped")}`;
      // A refused lookup (validateResponse throws and header.tsx has no catch) is an unhandled promise rejection: jest-circus reports
      // it outside the test body, so it cannot be written as an it.failing; it is registered without a Jest reproduction (COV-DEF-378).

      describe("answers a user without a name", () => {
        let api: ReturnType<typeof renderHeader>["api"];
        beforeEach(() => {
          ({ api } = renderHeader({
            application: editedApp(),
            context: blockedContext(),
            api: { get: { [detailUrl]: { success: true, data: { email: EDITING_EMAIL } } } },
          }));
        });

        it(
          "(precondition) asks for the user of the application",
          async () => {
            await waitFor(() => expect(screen.getByText(somebody)).toBeInTheDocument());
            await waitFor(() => expect(api.callsTo("get", detailUrl)).toHaveLength(1));
          },
          HEADER_TIMEOUT
        );

        // COV-DEF-379: the memoised header end depends on editingUser?.name but renders editingUser?.email, so a user without a name leaves the hint stale (plans/coverage-defects.md)
        it.failing(
          "COV-DEF-379 shows the email of the editing user",
          async () => {
            expect(await screen.findByText(`${EDITING_EMAIL} ${trans("header.AppEditingBlockedMessageSnipped")}`)).toBeInTheDocument();
          },
          HEADER_TIMEOUT
        );
      });
    });
  });
});

describe("AppHeader (manager pages)", () => {
  function renderAppHeader(options: { orgDev?: boolean; branding?: Record<string, unknown>; showBrandName?: boolean } = {}) {
    const user = signedInUser({ orgDev: options.orgDev ?? false });
    return renderAppPageWithActions(<AppHeader showBrandName={options.showBrandName} />, {
      preloadedState: userState(user, {
        ui: { enterprise: { globalBranding: options.branding ? { config_set: options.branding } : undefined } },
      } as any),
    });
  }

  it(
    "links the brand to the application list through the history",
    () => {
      renderAppHeader();
      const link = screen.getByRole("link", { name: trans("home.home") });
      expect(link).toHaveAttribute("href", ALL_APPLICATIONS_URL);

      const notPrevented = fireEvent.click(link);

      expect(notPrevented).toBe(false);
      expect(history.location.pathname).toBe(ALL_APPLICATIONS_URL);
    },
    HEADER_TIMEOUT
  );

  it(
    "shows the brand name when asked and the profile avatar",
    () => {
      renderAppHeader({ showBrandName: true });
      expect(screen.getByTitle(trans("productName"))).toBeInTheDocument();
      expect(screen.getByTitle(USER_NAME)).toBeInTheDocument();
    },
    HEADER_TIMEOUT
  );

  it(
    "shows the star button of the repository only to developers",
    () => {
      const developer = renderAppHeader({ orgDev: true });
      expect(developer.container.querySelector("a[aria-label='Star lowcoder-org/lowcoder on GitHub'], span")).not.toBeNull();
      expect(document.body.textContent).toContain("Star");
      developer.unmount();

      renderAppHeader({ orgDev: false });
      expect(document.body.textContent).not.toContain("Star");
    },
    HEADER_TIMEOUT
  );

  it(
    "uses the header color of the branding",
    () => {
      const { container } = renderAppHeader({ branding: { appHeaderColor: HEADER_COLOR } });
      expect(container.querySelector("header")).toHaveStyle({ backgroundColor: HEADER_COLOR });
    },
    HEADER_TIMEOUT
  );
});
