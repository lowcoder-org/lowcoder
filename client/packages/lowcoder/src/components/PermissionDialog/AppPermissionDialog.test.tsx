import { default as App } from "antd/es/app";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import GlobalInstances from "lowcoder-design/src/components/GlobalInstances";
import { AppTypeEnum } from "constants/applicationConstants";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { ExternalEditorContext } from "util/context/ExternalEditorContext";
import { stubMatchMedia, stubExecCommandCopy } from "test/browser.test.helpers";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import { createTestStore, renderPage } from "test/pageHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { AppPermissionDialog } from "./AppPermissionDialog";

/** The version form (antd Form, radios, text input) is slow to mount and to type into under a loaded parallel run. */
const SLOW_TEST_MS = 30000;
const APP_ID = "app-1";
const CREATOR_ID = "u-creator";
const PERMISSIONS_URL = `/applications/${APP_ID}/permissions`;
const PUBLIC_URL = `/applications/${APP_ID}/public-to-all`;
const MARKETPLACE_URL = `/applications/${APP_ID}/public-to-marketplace`;
const AVAILABLE_URL = `/applications/${APP_ID}/groups-members/available`;

const permissionInfo = (overrides: Record<string, unknown> = {}) => ({
  orgName: "Acme",
  creatorId: CREATOR_ID,
  permissions: [
    { permissionId: "p1", type: "USER", id: "u-ann", role: "viewer", name: "Ann Lee", avatar: "" },
    { permissionId: "p0", type: "USER", id: CREATOR_ID, role: "owner", name: "Carl Creator", avatar: "" },
    { permissionId: "p2", type: "GROUP", id: "g-team", role: "editor", name: "Team A", avatar: "" },
  ],
  invitationCodes: [],
  publicToAll: false,
  publicToMarketplace: false,
  ...overrides,
});

type Mount = {
  info?: Record<string, unknown> | null;
  appType?: AppTypeEnum;
  routes?: Parameters<typeof stubApi>[0];
  publishedVersion?: string;
};

function mount({ info = permissionInfo(), appType = AppTypeEnum.Application, routes = {}, publishedVersion }: Mount = {}) {
  stubMatchMedia(false);
  const http = stubApi({ get: { [AVAILABLE_URL]: { data: [] } }, ...routes });
  const { store } = createTestStore({
    preloadedState: {
      ui: { application: { currentApplication: { applicationId: APP_ID }, ...(info ? { appPermissionInfo: info } : {}) } },
    } as any,
  });
  const dispatch = jest.spyOn(store, "dispatch");
  const onVisibleChange = jest.fn();
  const view = renderPage(
    <App>
      <GlobalInstances />
      <ExternalEditorContext.Provider value={{ applicationId: APP_ID, appType }}>
        <AppPermissionDialog applicationId={APP_ID} visible onVisibleChange={onVisibleChange} publishedVersion={publishedVersion} />
      </ExternalEditorContext.Provider>
    </App>,
    { store }
  );
  const actions = (type: string) => dispatch.mock.calls.map(([a]) => a as any).filter((a) => a.type === type);
  return { ...view, http, store, dispatch, actions, onVisibleChange, user: setupUser() };
}

/** The switches are bare checkboxes; the one belonging to a label is found through the label text. */
function switchOf(label: RegExp | string) {
  let node: HTMLElement | null = screen.getByText(label);
  while (node && !node.querySelector("input[type='checkbox']")) {
    node = node.parentElement;
  }
  return node!.querySelector("input[type='checkbox']") as HTMLInputElement;
}

async function toVersionsStep(user: ReturnType<typeof setupUser>) {
  await user.click(screen.getByRole("button", { name: /Next/ }));
}

describe("[AppPermissionDialog] the permission step", () => {
  it("asks for the permissions of the application when it opens", () => {
    const { actions } = mount();
    expect(actions(ReduxActionTypes.FETCH_APP_PERMISSIONS)).toEqual([
      expect.objectContaining({ payload: { applicationId: APP_ID } }),
    ]);
  });

  it("shows a spinner instead of the list while the permissions are not there", () => {
    mount({ info: null });
    expect(screen.queryByText("Ann Lee")).not.toBeInTheDocument();
    expect(screen.queryByText("Team A")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Add members/ })).toBeInTheDocument();
  });

  it("lists the creator first, then the organization admins, then the other members", () => {
    mount();
    const names = screen.getAllByRole("listitem").map((li) => li.textContent ?? "");
    expect(names).toHaveLength(4);
    expect(names[0]).toContain("Carl Creator");
    expect(names[0]).toContain("Created by");
    expect(names[1]).toContain("Acme admins");
    expect(names[2]).toContain("Ann Lee");
    expect(names[3]).toContain("Team A");
  });

  it("lists the creator only once", () => {
    mount();
    expect(screen.getAllByText(/Carl Creator/)).toHaveLength(1);
  });

  it("starts with the organization admins when the creator is not among the permissions", () => {
    mount({ info: permissionInfo({ creatorId: "somebody-else" }) });
    const names = screen.getAllByRole("listitem").map((li) => li.textContent ?? "");
    expect(names[0]).toContain("Acme admins");
    expect(names).toHaveLength(4);
  });

  it("closes through the dialog close icon", async () => {
    const { user, onVisibleChange } = mount();
    await user.click(screen.getAllByText("icon-close.svg")[0]);
    expect(onVisibleChange).toHaveBeenCalledWith(false);
  });

  it("offers a new member through the add step and sends the grant, then refreshes the permissions", async () => {
    jest.useFakeTimers();
    try {
      const { http, actions } = mount({
        routes: {
          get: { [AVAILABLE_URL]: { data: [{ type: "User", data: { userId: "u-new", name: "Dan New" } }] } },
          put: { [PERMISSIONS_URL]: { success: true } },
        },
      });
      fireEvent.click(screen.getByRole("button", { name: /Add members/ }));
      await act(async () => {
        jest.advanceTimersByTime(500);
      });
      await act(async () => {
        await Promise.resolve();
      });
      const option = Array.from(document.querySelectorAll(".ant-select-item-option")).find((o) => o.textContent?.includes("Dan New"))!;
      fireEvent.click(option);
      fireEvent.click(screen.getByRole("button", { name: /Finish/ }));
      await act(async () => {
        await Promise.resolve();
      });
      expect(http.callsTo("put", PERMISSIONS_URL)).toHaveLength(1);
      expect(http.callsTo("put", PERMISSIONS_URL)[0].body).toEqual({ userIds: ["u-new"], groupIds: [], role: "viewer" });
      expect(actions(ReduxActionTypes.FETCH_APP_PERMISSIONS)).toHaveLength(2);
      expect(screen.getByText("Manage permissions")).toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it("tells the user why the grant failed and stays in the add step", async () => {
    jest.useFakeTimers();
    try {
      const { actions } = mount({
        routes: {
          get: { [AVAILABLE_URL]: { data: [{ type: "User", data: { userId: "u-new", name: "Dan New" } }] } },
          put: { [PERMISSIONS_URL]: { success: false, message: "no quota" } },
        },
      });
      fireEvent.click(screen.getByRole("button", { name: /Add members/ }));
      await act(async () => {
        jest.advanceTimersByTime(500);
      });
      await act(async () => {
        await Promise.resolve();
      });
      const option = Array.from(document.querySelectorAll(".ant-select-item-option")).find((o) => o.textContent?.includes("Dan New"))!;
      fireEvent.click(option);
      fireEvent.click(screen.getByRole("button", { name: /Finish/ }));
      await act(async () => {
        await Promise.resolve();
      });
      expect(await screen.findByText("Failed to add permission, no quota")).toBeInTheDocument();
      expect(actions(ReduxActionTypes.FETCH_APP_PERMISSIONS)).toHaveLength(1);
      expect(screen.queryByText("Manage permissions")).not.toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it("reports a rejected grant request the same way", async () => {
    jest.useFakeTimers();
    try {
      mount({
        routes: {
          get: { [AVAILABLE_URL]: { data: [{ type: "User", data: { userId: "u-new", name: "Dan New" } }] } },
          put: { [PERMISSIONS_URL]: rejection(new Error("offline")) as any },
        },
      });
      fireEvent.click(screen.getByRole("button", { name: /Add members/ }));
      await act(async () => {
        jest.advanceTimersByTime(500);
      });
      await act(async () => {
        await Promise.resolve();
      });
      const option = Array.from(document.querySelectorAll(".ant-select-item-option")).find((o) => o.textContent?.includes("Dan New"))!;
      fireEvent.click(option);
      fireEvent.click(screen.getByRole("button", { name: /Finish/ }));
      await act(async () => {
        await Promise.resolve();
      });
      expect(await screen.findByText("Failed to add permission, offline")).toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("[AppPermissionDialog] the versions step", () => {
  it("shows the share switches and the version form after Next", async () => {
    const { user } = mount();
    await toVersionsStep(user);
    expect(screen.getByText("Make the app public. Anyone can view.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publish" })).toBeInTheDocument();
  });

  it("goes back to the permission list with Back", async () => {
    const { user } = mount();
    await toVersionsStep(user);
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByText("Manage permissions")).toBeInTheDocument();
  });

  it("offers the next version numbers after the published one, with the minor bump preselected", async () => {
    const { user } = mount({ publishedVersion: "v1.2.3" });
    await toVersionsStep(user);
    expect(screen.getByRole("radio", { name: "v2.0.0" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "v1.3.0" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "v1.2.4" })).toBeInTheDocument();
  });

  it("offers the first versions when the app was never published", async () => {
    const { user } = mount();
    await toVersionsStep(user);
    expect(screen.getByRole("radio", { name: "v1.0.0" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "v0.1.0" })).toBeChecked();
  });

  it("publishes with the form values, then closes", async () => {
    const { user, actions, onVisibleChange } = mount({ publishedVersion: "v1.2.3" });
    await toVersionsStep(user);
    await user.click(screen.getByRole("radio", { name: "v2.0.0" }));
    await user.type(screen.getByRole("textbox"), "big release");
    await user.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(actions(ReduxActionTypes.PUBLISH_APPLICATION)).toHaveLength(1));
    expect(actions(ReduxActionTypes.PUBLISH_APPLICATION)[0].payload).toEqual({
      applicationId: APP_ID,
      request: { tag: "v2.0.0", commitMessage: "big release" },
    });
    expect(onVisibleChange).toHaveBeenCalledWith(false);
  }, SLOW_TEST_MS);

  describe("public access", () => {
    it("sends the switch to the server and records it in the store", async () => {
      const { user, http, actions } = mount({ routes: { put: { [PUBLIC_URL]: { success: true } } } });
      await toVersionsStep(user);
      await user.click(switchOf(/Make the app public/));
      await waitFor(() => expect(actions(ReduxActionTypes.UPDATE_APP_PERMISSION_INFO)).toHaveLength(1));
      expect(http.callsTo("put", PUBLIC_URL)[0].body).toEqual({ publicToAll: true });
      expect(actions(ReduxActionTypes.UPDATE_APP_PERMISSION_INFO)[0].payload).toEqual({ publicToAll: true });
    }, SLOW_TEST_MS);

    it("shows the share link and the marketplace switch only when the app is public", async () => {
      const { user } = mount({ info: permissionInfo({ publicToAll: true }) });
      await toVersionsStep(user);
      expect(screen.getByText(/Share link:/)).toBeInTheDocument();
      expect(switchOf(/Publish your App on the Public Marketplace/)).toBeInTheDocument();
      expect((screen.getByDisplayValue(/\/view$/) as HTMLInputElement).value).toBe(
        `${window.location.origin}/apps/${APP_ID}/view`
      );
    });

    it("hides them for a private app", async () => {
      const { user } = mount();
      await toVersionsStep(user);
      expect(screen.queryByText(/Share link:/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Marketplace/)).not.toBeInTheDocument();
    });

    it("reports a refused public switch", async () => {
      const { user, actions } = mount({ routes: { put: { [PUBLIC_URL]: { success: false, message: "not allowed" } } } });
      await toVersionsStep(user);
      await user.click(switchOf(/Make the app public/));
      expect(await screen.findByText("not allowed")).toBeInTheDocument();
      expect(actions(ReduxActionTypes.UPDATE_APP_PERMISSION_INFO)).toHaveLength(0);
    }, SLOW_TEST_MS);

    it("sends the marketplace switch and records it", async () => {
      const { user, http, actions } = mount({
        info: permissionInfo({ publicToAll: true }),
        routes: { put: { [MARKETPLACE_URL]: { success: true } } },
      });
      await toVersionsStep(user);
      await user.click(switchOf(/Public Marketplace/));
      await waitFor(() => expect(actions(ReduxActionTypes.UPDATE_APP_PERMISSION_INFO)).toHaveLength(1));
      expect(http.callsTo("put", MARKETPLACE_URL)[0].body).toEqual({ publicToMarketplace: true });
      expect(actions(ReduxActionTypes.UPDATE_APP_PERMISSION_INFO)[0].payload).toEqual({ publicToMarketplace: true });
      expect(screen.getByText(/Please make sure your app is well-named/)).toBeInTheDocument();
    }, SLOW_TEST_MS);

    it("reports a refused marketplace switch", async () => {
      const { user, actions } = mount({
        info: permissionInfo({ publicToAll: true }),
        routes: { put: { [MARKETPLACE_URL]: { success: false, message: "marketplace closed" } } },
      });
      await toVersionsStep(user);
      await user.click(switchOf(/Public Marketplace/));
      expect(await screen.findByText("marketplace closed")).toBeInTheDocument();
      expect(actions(ReduxActionTypes.UPDATE_APP_PERMISSION_INFO)).toHaveLength(0);
    }, SLOW_TEST_MS);

    it("follows the permission info when it changes in the store", async () => {
      const { user, store } = mount();
      await toVersionsStep(user);
      expect(switchOf(/Make the app public/)).not.toBeChecked();
      act(() => {
        store.dispatch({ type: ReduxActionTypes.UPDATE_APP_PERMISSION_INFO, payload: { publicToAll: true, publicToMarketplace: true } });
      });
      expect(switchOf(/Make the app public/)).toBeChecked();
      expect(switchOf(/Public Marketplace/)).toBeChecked();
    });
  });

  describe("the share link", () => {
    it("copies the link and confirms", async () => {
      const copied = stubExecCommandCopy();
      const { user } = mount({ info: permissionInfo({ publicToAll: true }) });
      await toVersionsStep(user);
      await user.click(screen.getByRole("button", { name: "Copy link" }));
      expect(await screen.findByText("Copied Successfully")).toBeInTheDocument();
      expect(copied.copied()).toContain(`${window.location.origin}/apps/${APP_ID}/view`);
    });
  });

  describe("module wording", () => {
    it("uses the module texts for a module", async () => {
      const { user } = mount({ appType: AppTypeEnum.Module, info: permissionInfo({ publicToAll: true }) });
      await toVersionsStep(user);
      expect(screen.getByText("Make the module public. Anyone can view.")).toBeInTheDocument();
      expect(screen.getByText(/Publish your Module/)).toBeInTheDocument();
    });

    describe("the member message of an application", () => {
      let memberLine: HTMLElement;
      beforeEach(async () => {
        const { user } = mount({ appType: AppTypeEnum.Application });
        await toVersionsStep(user);
        memberLine = screen.getByText(/All shared members can view this (app|module)\./);
      }, SLOW_TEST_MS);

      // fix-agnostic: the line is shown next to the public switch, whichever kind it names
      it("is shown in the versions step", () => {
        expect(memberLine).toBeInTheDocument();
        expect(screen.getByText("Make the app public. Anyone can view.")).toBeInTheDocument();
      });

      // COV-DEF-207: member message of the share step names the wrong kind (plans/coverage-defects.md)
      it.failing("COV-DEF-207 names an application", () => {
        expect(memberLine.textContent).toBe("All shared members can view this app.");
      });
    });
  });
});
