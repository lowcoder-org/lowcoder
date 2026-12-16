import { act, fireEvent, screen, within } from "@testing-library/react";
import { stubMatchMedia } from "test/browser.test.helpers";
import { stubApi, rejection } from "test/httpBoundary.test.helpers";
import { renderPage } from "test/pageHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { Permission, PermissionRole } from "./Permission";
import { registerRestorer } from "test/teardown.test.helpers";

const SEARCH_DEBOUNCE_MS = 500;
const APP_ID = "app-1";
const AVAILABLE_URL = `/applications/${APP_ID}/groups-members/available`;
const ORG_ID = "org-1";
const MEMBERS_URL = `/organizations/${ORG_ID}/members`;
const GROUPS_URL = "/groups/list";

const ROLES = [
  { label: "Viewer", value: PermissionRole.Viewer },
  { label: "Editor", value: PermissionRole.Editor },
  { label: "Owner", value: PermissionRole.Owner },
];

const AVAILABLE = [
  { type: "User", data: { userId: "u1", name: "Ann Lee", avatarUrl: "ann.png" } },
  { type: "User", data: { userId: "u2", name: "Bob Ray" } },
  { type: "Group", data: { groupId: "g1", groupName: "Team A" } },
  { type: "Group", data: { groupId: "", groupName: "No id" } },
  { type: "User", data: { userId: "u3", name: "" } },
];

const inApplication = { ui: { application: { currentApplication: { applicationId: APP_ID } } } } as any;

type Mount = {
  filterItems?: any[];
  contextType?: "application" | "organization";
  organizationId?: string;
  state?: any;
  routes?: Parameters<typeof stubApi>[0];
};

function mount({ filterItems = [], contextType = "application", organizationId, state = inApplication, routes }: Mount = {}) {
  jest.useFakeTimers();
  stubMatchMedia(false);
  const http = stubApi(routes ?? { get: { [AVAILABLE_URL]: { data: AVAILABLE } } });
  const onCancel = jest.fn();
  const addPermission = jest.fn();
  const view = renderPage(
    <Permission
      filterItems={filterItems}
      supportRoles={ROLES}
      onCancel={onCancel}
      addPermission={addPermission}
      contextType={contextType}
      organizationId={organizationId}
    />,
    { preloadedState: state }
  );
  return { ...view, http, onCancel, addPermission, user: setupUser({ fakeTimers: true }) };
}

afterEach(() => jest.useRealTimers());

/** Runs the debounced search and lets the answer of the stub arrive. */
async function search() {
  await act(async () => {
    jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
  });
  await act(async () => {
    await Promise.resolve();
  });
}

/** The names of the offered options: the label of the name, not the initials of the avatar in front of it. */
const optionTexts = () =>
  Array.from(document.querySelectorAll(".ant-select-item-option")).map((o) => Array.from(o.querySelectorAll("[title]")).pop()?.textContent);
const option = (text: string) => Array.from(document.querySelectorAll(".ant-select-item-option")).find((o) => o.textContent?.includes(text))!;
const pickOption = (text: string) => fireEvent.click(option(text));

async function chooseRole(label: string) {
  const roleSelect = screen.getAllByRole("combobox")[1];
  fireEvent.mouseDown(roleSelect);
  const found = Array.from(document.querySelectorAll(".ant-select-item-option")).find((o) => o.textContent === label)!;
  fireEvent.click(found);
}

describe("[Permission] candidates in an application", () => {
  it("asks the available members and groups of the application once the search settles", async () => {
    const { http } = mount();
    expect(http.calls()).toHaveLength(0);
    await search();
    expect(http.callsTo("get", AVAILABLE_URL)).toHaveLength(1);
    expect(http.callsTo("get", AVAILABLE_URL)[0].params).toEqual({ search: "" });
  });

  it("offers the users and groups that have a name and an id", async () => {
    mount();
    await search();
    expect(optionTexts()).toEqual(["Ann Lee", "Bob Ray", "Team A"]);
  });

  it("leaves out those that already have the permission", async () => {
    mount({ filterItems: [{ id: "u2", type: "User", permissionId: "p", role: "viewer", name: "Bob Ray" }, { id: "g1", type: "Group" }] });
    await search();
    expect(optionTexts()).toEqual(["Ann Lee"]);
  });

  // fix agnostic precondition of COV-DEF-208: an item of another kind with the same id is not left out
  it("keeps a group that has the id of a user that already has the permission", async () => {
    mount({ filterItems: [{ id: "g1", type: "User", permissionId: "p", role: "viewer", name: "x" }] });
    await search();
    expect(optionTexts()).toEqual(["Ann Lee", "Bob Ray", "Team A"]);
  });

  describe("members that were granted through the permission list of the server", () => {
    beforeEach(async () => {
      // the permission list of the server writes the kind in capitals ("USER", "GROUP"), as the dialogs compare it
      mount({ filterItems: [{ id: "u2", type: "USER", permissionId: "p", role: "viewer", name: "Bob Ray" }] });
      await search();
    });

    // fix-agnostic: whatever the filter does about Bob, the members that have no permission stay offered
    it("still offers the members and groups that have no permission", () => {
      expect(optionTexts()).toEqual(expect.arrayContaining(["Ann Lee", "Team A"]));
    });

    // COV-DEF-208: the filter compares "USER" with "User" and leaves nobody out (plans/coverage-defects.md)
    it.failing("COV-DEF-208 are not offered again", () => {
      expect(optionTexts()).not.toContain("Bob Ray");
    });
  });

  it("searches again with what is typed into the search field, after the debounce", async () => {
    const { http, user } = mount({
      routes: { get: { [AVAILABLE_URL]: (request) => ({ data: AVAILABLE.filter((x: any) => (x.data.name ?? x.data.groupName).includes((request.params as any).search)) }) } },
    });
    await search();
    fireEvent.change(screen.getByPlaceholderText("Please enter a name to search members"), { target: { value: "Ann" } });
    expect(http.callsTo("get", AVAILABLE_URL)).toHaveLength(1);
    await search();
    expect(http.callsTo("get", AVAILABLE_URL)).toHaveLength(2);
    expect(http.callsTo("get", AVAILABLE_URL)[1].params).toEqual({ search: "Ann" });
    expect(optionTexts()).toEqual(["Ann Lee"]);
    expect(user).toBeDefined();
  });

  it("keeps the options it has when a later search fails", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    registerRestorer(() => consoleError.mockRestore());
    let fail = false;
    mount({
      routes: { get: { [AVAILABLE_URL]: () => (fail ? rejection(new Error("network down")) : { data: AVAILABLE }) } },
    });
    await search();
    expect(optionTexts()).toEqual(["Ann Lee", "Bob Ray", "Team A"]);
    fail = true;
    fireEvent.change(screen.getByPlaceholderText("Please enter a name to search members"), { target: { value: "x" } });
    await search();
    expect(consoleError).toHaveBeenCalledWith("Failed to fetch data: ", expect.anything());
    expect(optionTexts()).toEqual(["Ann Lee", "Bob Ray", "Team A"]);
  });

  it("shows no options and sends no request when the application is not known", async () => {
    const { http } = mount({ state: {}, routes: {} });
    await search();
    expect(http.calls()).toEqual([]);
    expect(optionTexts()).toEqual([]);
  });
});

describe("[Permission] candidates in an organization", () => {
  const ORG_ROUTES = {
    get: {
      [MEMBERS_URL]: { data: { members: [{ userId: "u1", name: "Ann Lee", avatarUrl: "ann.png" }, { userId: "u2", name: "Bob Ray" }] } },
      [GROUPS_URL]: { data: [{ groupId: "g1", groupName: "Team A" }] },
    },
  } as const;

  it("lists the groups and members of the organization", async () => {
    const { http } = mount({ contextType: "organization", organizationId: ORG_ID, state: {}, routes: ORG_ROUTES });
    await search();
    expect(http.callsTo("get", MEMBERS_URL)).toHaveLength(1);
    expect(http.callsTo("get", GROUPS_URL)).toHaveLength(1);
    expect(optionTexts()).toEqual(["Team A", "Ann Lee", "Bob Ray"]);
  });

  it("filters the list by the search text, case insensitive", async () => {
    mount({ contextType: "organization", organizationId: ORG_ID, state: {}, routes: ORG_ROUTES });
    await search();
    fireEvent.change(screen.getByPlaceholderText("Please enter a name to search members"), { target: { value: "bob" } });
    await search();
    expect(optionTexts()).toEqual(["Bob Ray"]);
  });

  it("copes with an organization without members and groups", async () => {
    mount({
      contextType: "organization",
      organizationId: ORG_ID,
      state: {},
      routes: { get: { [MEMBERS_URL]: { data: {} }, [GROUPS_URL]: { data: null } } } as any,
    });
    await search();
    expect(optionTexts()).toEqual([]);
  });

  it("sends no request without an organization id", async () => {
    const { http } = mount({ contextType: "organization", state: {}, routes: {} });
    await search();
    expect(http.calls()).toEqual([]);
  });

  it("keeps the options it has when a request fails", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    registerRestorer(() => consoleError.mockRestore());
    mount({
      contextType: "organization",
      organizationId: ORG_ID,
      state: {},
      routes: { get: { [MEMBERS_URL]: rejection(new Error("network down")), [GROUPS_URL]: [] } } as any,
    });
    await search();
    expect(optionTexts()).toEqual([]);
    expect(consoleError).toHaveBeenCalled();
  });
});

describe("[Permission] choosing", () => {
  it("adds the chosen users and groups with the default role", async () => {
    const { addPermission } = mount();
    await search();
    pickOption("Ann Lee");
    pickOption("Team A");
    pickOption("Bob Ray");
    fireEvent.click(screen.getByRole("button", { name: /Finish/ }));
    expect(addPermission).toHaveBeenCalledTimes(1);
    expect(addPermission).toHaveBeenCalledWith(["u1", "u2"], ["g1"], "viewer");
  });

  it("adds with the role that was chosen for them", async () => {
    const { addPermission } = mount();
    await search();
    pickOption("Ann Lee");
    await chooseRole("Editor");
    fireEvent.click(screen.getByRole("button", { name: /Finish/ }));
    expect(addPermission).toHaveBeenCalledWith(["u1"], [], "editor");
  });

  it("leaves out an entry that was taken back", async () => {
    const { addPermission } = mount();
    await search();
    pickOption("Ann Lee");
    pickOption("Bob Ray");
    // choosing a chosen option takes it back
    pickOption("Ann Lee");
    fireEvent.click(screen.getByRole("button", { name: /Finish/ }));
    expect(addPermission).toHaveBeenCalledWith(["u2"], [], "viewer");
  });

  it("takes an entry back with the close icon of its tag", async () => {
    const { addPermission } = mount();
    await search();
    pickOption("Ann Lee");
    pickOption("Bob Ray");
    const tag = Array.from(document.querySelectorAll(".ant-tag")).find((t) => t.textContent?.includes("Ann Lee"))!;
    fireEvent.click(tag.querySelector(".ant-tag-close-icon")!);
    fireEvent.click(screen.getByRole("button", { name: /Finish/ }));
    expect(addPermission).toHaveBeenCalledWith(["u2"], [], "viewer");
  });

  it("shows the chosen entries as tags with their names", async () => {
    mount();
    await search();
    pickOption("Ann Lee");
    pickOption("Team A");
    const tags = Array.from(document.querySelectorAll(".ant-tag")).map((t) => t.textContent);
    expect(tags).toHaveLength(2);
    expect(tags[0]).toContain("Ann Lee");
    expect(tags[1]).toContain("Team A");
  });

  it("shows the role selector only when something is chosen", async () => {
    mount();
    await search();
    const roleSelect = () => screen.getAllByRole("combobox", { hidden: true })[1].closest(".ant-select")!.parentElement as HTMLElement;
    expect(getComputedStyle(roleSelect()).display).toBe("none");
    pickOption("Ann Lee");
    expect(getComputedStyle(roleSelect()).display).not.toBe("none");
  });

  it("cancels without adding when nothing is chosen and Finish is pressed", async () => {
    const { addPermission, onCancel } = mount();
    await search();
    fireEvent.click(screen.getByRole("button", { name: /Finish/ }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(addPermission).not.toHaveBeenCalled();
  });

  it("cancels on the cancel button", async () => {
    const { addPermission, onCancel } = mount();
    await search();
    fireEvent.click(screen.getByRole("button", { name: /Cancel/ }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(addPermission).not.toHaveBeenCalled();
  });

  it("stops searching when it is removed", async () => {
    const { http, unmount } = mount();
    unmount();
    await search();
    expect(http.calls()).toEqual([]);
  });
});
