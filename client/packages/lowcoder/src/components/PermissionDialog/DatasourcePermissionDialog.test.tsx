import { useState } from "react";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { stubMatchMedia } from "test/browser.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { createTestStore, renderPage } from "test/pageHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { DatasourcePermissionDialog } from "./DatasourcePermissionDialog";

const DATASOURCE_ID = "ds-1";
const ORG_ID = "org-7";
const CREATOR_ID = "u-creator";
const MEMBERS_URL = `/organizations/${ORG_ID}/members`;
const GROUPS_URL = "/groups/list";
const SEARCH_DEBOUNCE_MS = 500;

const permissionInfo = () => ({
  orgName: "Acme",
  creatorId: CREATOR_ID,
  userPermissions: [
    { permissionId: "p-ann", type: "USER", id: "u-ann", role: "viewer", name: "Ann Lee", avatar: "" },
    { permissionId: "p-creator", type: "USER", id: CREATOR_ID, role: "owner", name: "Carl Creator", avatar: "" },
  ],
  groupPermissions: [{ permissionId: "p-team", type: "GROUP", id: "g-team", role: "viewer", name: "Team A", avatar: "" }],
});

function mount({ info = permissionInfo() as any }: { info?: any } = {}) {
  stubMatchMedia(false);
  const http = stubApi({
    get: {
      [MEMBERS_URL]: { data: { members: [{ userId: "u-new", name: "Dan New" }] } },
      [GROUPS_URL]: { data: [] },
    },
  });
  const { store } = createTestStore({
    preloadedState: {
      ui: { users: { user: { currentOrgId: ORG_ID } } },
      entities: { datasource: { permissionInfo: info ? { [DATASOURCE_ID]: info } : {} } },
    } as any,
  });
  const dispatch = jest.spyOn(store, "dispatch");
  const onVisibleChange = jest.fn();
  const view = renderPage(
    <DatasourcePermissionDialog datasourceId={DATASOURCE_ID} visible onVisibleChange={onVisibleChange} />,
    { store }
  );
  const actions = (type: string) => dispatch.mock.calls.map(([a]) => a as any).filter((a) => a.type === type);
  return { ...view, http, store, dispatch, actions, onVisibleChange, user: setupUser() };
}

const rowOf = (name: string) => screen.getAllByTitle(name)[0].closest("li") as HTMLElement;

async function choose(row: HTMLElement, label: string) {
  fireEvent.mouseDown(within(row).getByRole("combobox"));
  const option = await waitFor(() => {
    const found = Array.from(document.querySelectorAll(".ant-select-item-option")).find((o) => o.textContent === label);
    if (!found) throw new Error(`option ${label} is not shown`);
    return found;
  });
  fireEvent.click(option);
}

describe("[DatasourcePermissionDialog]", () => {
  it("asks for the permissions of the datasource when it opens", () => {
    const { actions } = mount();
    expect(actions(ReduxActionTypes.FETCH_DATASOURCE_PERMISSION_INIT)).toEqual([
      expect.objectContaining({ payload: { datasourceId: DATASOURCE_ID } }),
    ]);
  });

  it("shows the title and the datasource roles", () => {
    mount();
    expect(screen.getByText("Access Control")).toBeInTheDocument();
    expect(within(rowOf("Ann Lee")).getByText("Can Use")).toBeInTheDocument();
    expect(within(rowOf("Carl Creator")).getByText("Can Manage")).toBeInTheDocument();
  });

  it("lists the creator, the organization admins, the groups and then the users", () => {
    mount();
    const names = screen.getAllByRole("listitem").map((li) => li.textContent ?? "");
    expect(names).toHaveLength(4);
    expect(names[0]).toContain("Carl Creator");
    expect(names[0]).toContain("Created by");
    expect(names[1]).toContain("Acme admins");
    expect(names[2]).toContain("Team A");
    expect(names[3]).toContain("Ann Lee");
  });

  it("lists the organization admins first when the creator has no permission entry", () => {
    const info = permissionInfo();
    info.creatorId = "nobody";
    mount({ info });
    const names = screen.getAllByRole("listitem").map((li) => li.textContent ?? "");
    expect(names[0]).toContain("Acme admins");
    expect(names).toHaveLength(4);
  });

  it("shows no list while the permissions of this datasource are not loaded", () => {
    mount({ info: null });
    expect(screen.queryByText("Ann Lee")).not.toBeInTheDocument();
    expect(screen.queryByText("Acme admins")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Add members/ })).toBeInTheDocument();
  });

  it("does not show the permissions of another datasource", () => {
    const { store } = createTestStore({
      preloadedState: { entities: { datasource: { permissionInfo: { other: permissionInfo() } } } } as any,
    });
    stubMatchMedia(false);
    stubApi({});
    renderPage(<DatasourcePermissionDialog datasourceId={DATASOURCE_ID} visible onVisibleChange={jest.fn()} />, { store });
    expect(screen.queryByText("Ann Lee")).not.toBeInTheDocument();
  });

  it("changes a role through an update action with the permission id", async () => {
    const { actions } = mount();
    await choose(rowOf("Ann Lee"), "Can Manage");
    expect(actions(ReduxActionTypes.UPDATE_DATASOURCE_PERMISSION_INIT)).toEqual([
      expect.objectContaining({ payload: { datasourceId: DATASOURCE_ID, permissionId: "p-ann", role: "owner" } }),
    ]);
    expect(actions(ReduxActionTypes.DELETE_DATASOURCE_PERMISSION_INIT)).toHaveLength(0);
  });

  it("removes a permission through a delete action", async () => {
    const { actions } = mount();
    await choose(rowOf("Team A"), "Remove");
    expect(actions(ReduxActionTypes.DELETE_DATASOURCE_PERMISSION_INIT)).toEqual([
      expect.objectContaining({ payload: { datasourceId: DATASOURCE_ID, permissionId: "p-team" } }),
    ]);
    expect(actions(ReduxActionTypes.UPDATE_DATASOURCE_PERMISSION_INIT)).toHaveLength(0);
  });

  it("searches the members of the organization of the user and grants through an action whose callback returns to the list", async () => {
    jest.useFakeTimers();
    try {
      const { http, actions } = mount();
      fireEvent.click(screen.getByRole("button", { name: /Add members/ }));
      await act(async () => {
        jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(http.callsTo("get", MEMBERS_URL)).toHaveLength(1);
      const option = Array.from(document.querySelectorAll(".ant-select-item-option")).find((o) => o.textContent?.includes("Dan New"))!;
      fireEvent.click(option);
      fireEvent.click(screen.getByRole("button", { name: /Finish/ }));

      const grants = actions(ReduxActionTypes.GRANT_DATASOURCE_PERMISSION_INIT);
      expect(grants).toHaveLength(1);
      expect(grants[0].payload).toEqual({ datasourceId: DATASOURCE_ID, userIds: ["u-new"], groupIds: [], role: "viewer" });
      expect(screen.queryByText("Access Control")).not.toBeInTheDocument();

      act(() => grants[0].onSuccessCallback({}));
      expect(screen.getByText("Access Control")).toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it("closes through the close icon", async () => {
    const { user, onVisibleChange } = mount();
    await user.click(screen.getAllByText("icon-close.svg")[0]);
    expect(onVisibleChange).toHaveBeenCalledWith(false);
  });

  it("fetches again when it is shown for another datasource", async () => {
    stubMatchMedia(false);
    stubApi({});
    const { store } = createTestStore({ preloadedState: { ui: { users: { user: { currentOrgId: ORG_ID } } } } as any });
    const dispatch = jest.spyOn(store, "dispatch");
    const Host = () => {
      const [id, setId] = useState(DATASOURCE_ID);
      return (
        <>
          <button onClick={() => setId("ds-2")}>switch</button>
          <DatasourcePermissionDialog datasourceId={id} visible onVisibleChange={jest.fn()} />
        </>
      );
    };
    renderPage(<Host />, { store });
    fireEvent.click(screen.getByRole("button", { name: "switch" }));
    const fetched = dispatch.mock.calls
      .map(([a]) => a as any)
      .filter((a) => a.type === ReduxActionTypes.FETCH_DATASOURCE_PERMISSION_INIT)
      .map((a) => a.payload.datasourceId);
    expect(fetched).toEqual([DATASOURCE_ID, "ds-2"]);
  });
});
