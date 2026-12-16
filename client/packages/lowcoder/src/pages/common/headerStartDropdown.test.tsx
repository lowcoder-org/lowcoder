import { act, screen, waitFor } from "@testing-library/react";
import { AppTypeEnum } from "constants/applicationConstants";
import { PUBLIC_APP_ID } from "constants/publicApp";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { BASE_URL } from "constants/routesURL";
import { trans } from "i18n";
import ApplicationApi from "api/applicationApi";
import { ExternalEditorContext } from "util/context/ExternalEditorContext";
import history from "util/history";
import { stubMatchMedia } from "test/browser.test.helpers";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import { ORG_ID, renderAppPageWithActions, signedInUser, userState } from "test/pagesMisc/pagesMisc.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { HeaderStartDropdown, TypeName } from "./headerStartDropdown";

const DROPDOWN_TIMEOUT = 20000;
const APP_ID = "app-1";
const APP_NAME = "Sales dashboard";
const ROUTE = `/apps/${APP_ID}/edit`;
const ROUTE_PATH = "/apps/:applicationId/edit";
const DETAIL_URL = ApplicationApi.getAppEditingInfoURL(APP_ID);

const appMeta = (overrides: Record<string, unknown> = {}) => ({
  applicationId: APP_ID,
  orgId: ORG_ID,
  name: APP_NAME,
  applicationType: AppTypeEnum.Application,
  role: "viewer",
  ...overrides,
});

beforeEach(() => {
  stubMatchMedia(false);
  history.replace("/start");
  registerRestorer(() => history.replace("/"));
});

type RenderOptions = {
  application?: Record<string, unknown> | null;
  adminRole?: boolean;
  snapshot?: boolean;
  marketplace?: boolean;
  context?: Record<string, unknown>;
  setEdit?: jest.Mock;
};

function renderDropdown(options: RenderOptions = {}) {
  const user = signedInUser({ orgRoleMap: new Map([[ORG_ID, options.adminRole === false ? "member" : "admin"]]) });
  const application = options.application === null ? undefined : options.application ?? appMeta();
  const setEdit = options.setEdit ?? jest.fn();
  const rendered = renderAppPageWithActions(
    <ExternalEditorContext.Provider
      value={{ applicationId: APP_ID, appType: AppTypeEnum.Application, ...(options.context as object) }}
    >
      <HeaderStartDropdown setEdit={setEdit} isViewMarketplaceMode={options.marketplace} />
    </ExternalEditorContext.Provider>,
    {
      route: ROUTE,
      path: ROUTE_PATH,
      preloadedState: userState(user, {
        ui: { application: { currentApplication: application }, appSnapshot: { showAppSnapshot: Boolean(options.snapshot) } },
      } as any),
    }
  );
  return { ...rendered, setEdit };
}

async function openMenu(user: ReturnType<typeof setupUser>) {
  await user.click(screen.getByText(APP_NAME));
}

const menuLabels = () =>
  Array.from(document.querySelectorAll(".ant-dropdown-menu-item")).map((item) => item.textContent);

describe("HeaderStartDropdown", () => {
  it(
    "shows the name of the application",
    () => {
      renderDropdown();
      expect(screen.getByText(APP_NAME)).toBeInTheDocument();
    },
    DROPDOWN_TIMEOUT
  );

  it(
    "shows no name for a page without an application",
    () => {
      const { container } = renderDropdown({ application: null });
      expect(container.querySelector(".taco-edit-text-body")?.textContent).toBe("");
    },
    DROPDOWN_TIMEOUT
  );

  it(
    "marks a module with the module icon",
    () => {
      const { container } = renderDropdown({ context: { appType: AppTypeEnum.Module } });
      expect(container.querySelector(".module")).not.toBeNull();
    },
    DROPDOWN_TIMEOUT
  );

  it(
    "offers edit, trash, export and duplicate to somebody who can edit the application",
    async () => {
      const user = setupUser();
      renderDropdown();
      await openMenu(user);
      await screen.findByText(trans("header.export"));
      expect(menuLabels()).toEqual([
        trans("header.editName"),
        trans("home.moveToTrash"),
        trans("header.export"),
        trans("header.duplicate", { type: TypeName[AppTypeEnum.Application].toLowerCase() }),
      ]);
    },
    DROPDOWN_TIMEOUT
  );

  it(
    "offers only export and duplicate to somebody who cannot edit the application",
    async () => {
      const user = setupUser();
      renderDropdown({ adminRole: false });
      await openMenu(user);
      await screen.findByText(trans("header.export"));
      expect(menuLabels()).toEqual([
        trans("header.export"),
        trans("header.duplicate", { type: TypeName[AppTypeEnum.Application].toLowerCase() }),
      ]);
    },
    DROPDOWN_TIMEOUT
  );

  it(
    "offers only export and duplicate in the marketplace view even to an editor",
    async () => {
      const user = setupUser();
      renderDropdown({ marketplace: true });
      await openMenu(user);
      await screen.findByText(trans("header.export"));
      expect(menuLabels()).toEqual([
        trans("header.export"),
        trans("header.duplicate", { type: TypeName[AppTypeEnum.Application].toLowerCase() }),
      ]);
    },
    DROPDOWN_TIMEOUT
  );

  it(
    "offers no duplicate for the public application",
    async () => {
      const user = setupUser();
      renderDropdown({ application: appMeta({ applicationId: PUBLIC_APP_ID }), adminRole: false });
      await openMenu(user);
      await screen.findByText(trans("header.export"));
      expect(menuLabels()).toEqual([trans("header.export")]);
    },
    DROPDOWN_TIMEOUT
  );

  it(
    "does not open while a snapshot is shown",
    async () => {
      const user = setupUser();
      renderDropdown({ snapshot: true });
      await openMenu(user);
      expect(menuLabels()).toEqual([]);
    },
    DROPDOWN_TIMEOUT
  );

  it(
    "asks the caller to start the rename when edit is chosen",
    async () => {
      const user = setupUser();
      const { setEdit } = renderDropdown();
      await openMenu(user);

      await user.click(await screen.findByText(trans("header.editName")));

      expect(setEdit).toHaveBeenCalledTimes(1);
    },
    DROPDOWN_TIMEOUT
  );

  describe("export", () => {
    let clicked: { download: string; href: string }[];

    beforeEach(() => {
      clicked = [];
      const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
        clicked.push({ download: this.download, href: this.href });
      });
      const createObjectURL = jest.spyOn(URL, "createObjectURL").mockImplementation(() => "blob:export-url");
      const revokeObjectURL = jest.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
      registerRestorer(() => {
        click.mockRestore();
        createObjectURL.mockRestore();
        revokeObjectURL.mockRestore();
      });
    });

    it(
      "downloads the editing version of the application as a json file",
      async () => {
        const user = setupUser();
        const api = stubApi({
          get: {
            [DETAIL_URL]: {
              success: true,
              data: { applicationInfoView: { name: APP_NAME, applicationId: APP_ID, applicationType: 1 }, applicationDSL: { ui: {} } },
            },
          },
        });
        renderDropdown();
        await openMenu(user);

        await user.click(await screen.findByText(trans("header.export")));

        await waitFor(() => expect(clicked).toEqual([{ download: `${APP_NAME}.json`, href: "blob:export-url" }]));
        expect(api.callsTo("get", DETAIL_URL)).toHaveLength(1);
      },
      DROPDOWN_TIMEOUT
    );

    it(
      "exports the public application through the function of the editor context",
      async () => {
        const user = setupUser();
        const exportPublicAppToJson = jest.fn();
        const api = stubApi({});
        renderDropdown({ application: appMeta({ applicationId: PUBLIC_APP_ID }), context: { exportPublicAppToJson } });
        await openMenu(user);

        await user.click(await screen.findByText(trans("header.export")));

        expect(exportPublicAppToJson).toHaveBeenCalledTimes(1);
        expect(api.calls()).toEqual([]);
      },
      DROPDOWN_TIMEOUT
    );

    it(
      "reports an export error when loading the application fails",
      async () => {
        const user = setupUser();
        stubApi({ get: { [DETAIL_URL]: rejection(new Error("offline")) } });
        renderDropdown();
        await openMenu(user);

        await user.click(await screen.findByText(trans("header.export")));

        expect(await screen.findByText(trans("home.exportError", { message: "offline" }))).toBeInTheDocument();
        expect(clicked).toEqual([]);
      },
      DROPDOWN_TIMEOUT
    );
  });

  it(
    "opens the copy dialog when duplicate is chosen",
    async () => {
      const user = setupUser();
      renderDropdown();
      await openMenu(user);

      await user.click(await screen.findByText(trans("header.duplicate", { type: TypeName[AppTypeEnum.Application].toLowerCase() })));

      expect(await screen.findByText(trans("home.copyModalTitle", { name: APP_NAME }))).toBeInTheDocument();
    },
    DROPDOWN_TIMEOUT
  );

  describe("move to trash", () => {
    async function confirmTrash(user: ReturnType<typeof setupUser>) {
      await openMenu(user);
      await user.click(await screen.findByText(trans("home.moveToTrash")));
      const confirmButton = await screen.findByRole("button", { name: trans("home.moveToTrash") });
      await user.click(confirmButton);
    }

    it(
      "asks for a confirmation and dispatches the recycle of the application with the app id",
      async () => {
        const user = setupUser();
        const { actionsOfType } = renderDropdown();
        await openMenu(user);
        await user.click(await screen.findByText(trans("home.moveToTrash")));

        expect(await screen.findByText(/will be moved to trash/)).toBeInTheDocument();
        expect(actionsOfType(ReduxActionTypes.RECYCLE_APPLICATION_INIT)).toEqual([]);

        await user.click(await screen.findByRole("button", { name: trans("home.moveToTrash") }));

        const recycled = actionsOfType(ReduxActionTypes.RECYCLE_APPLICATION_INIT);
        expect(recycled).toHaveLength(1);
        expect(recycled[0].payload).toEqual({ applicationId: APP_ID, folderId: "" });
      },
      DROPDOWN_TIMEOUT
    );

    it(
      "reports the success and goes to the home page when the recycle succeeds",
      async () => {
        const user = setupUser();
        const { actionsOfType } = renderDropdown();
        await confirmTrash(user);

        act(() => {
          actionsOfType(ReduxActionTypes.RECYCLE_APPLICATION_INIT)[0].onSuccessCallback({});
        });

        expect(await screen.findByText(trans("success"))).toBeInTheDocument();
        expect(history.location.pathname).toBe(BASE_URL);
      },
      DROPDOWN_TIMEOUT
    );

    it(
      "reports the delete error and stays when the recycle fails",
      async () => {
        const user = setupUser();
        const { actionsOfType } = renderDropdown();
        await confirmTrash(user);

        act(() => {
          actionsOfType(ReduxActionTypes.RECYCLE_APPLICATION_INIT)[0].onErrorCallback();
        });

        expect(await screen.findByText(trans("home.deleteErrorMsg"))).toBeInTheDocument();
        expect(history.location.pathname).toBe("/start");
      },
      DROPDOWN_TIMEOUT
    );
  });

  describe("when the open application is replaced by the public application", () => {
    let user: ReturnType<typeof setupUser>;

    beforeEach(() => {
      user = setupUser();
      const { store } = renderDropdown({ adminRole: false });
      act(() => {
        store.dispatch({
          type: ReduxActionTypes.FETCH_APP_PUBLISH_DETAIL_SUCCESS,
          payload: { applicationInfoView: appMeta({ applicationId: PUBLIC_APP_ID, name: "Public app" }) },
        });
      });
    });

    it(
      "(precondition) shows the new name and the export entry",
      async () => {
        await user.click(screen.getByText("Public app"));

        expect(await screen.findByText(trans("header.export"))).toBeInTheDocument();
      },
      DROPDOWN_TIMEOUT
    );

    // COV-DEF-377: the menu items are memoised on isEditable and isMarketplace only, so a change of application keeps the old items (plans/coverage-defects.md)
    it.failing(
      "COV-DEF-377 offers no duplicate for the public application that replaced a normal one",
      async () => {
        await user.click(screen.getByText("Public app"));
        await screen.findByText(trans("header.export"));

        expect(menuLabels()).toEqual([trans("header.export")]);
      },
      DROPDOWN_TIMEOUT
    );
  });
});
