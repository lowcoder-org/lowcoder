import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { stubMatchMedia } from "test/browser.test.helpers";
import { renderPage } from "test/pageHarness.test.helpers";
import { PermissionItem, PermissionItemsType, PermissionList } from "./PermissionList";
import { PermissionRole } from "./Permission";

const ROLES = [
  { label: "Viewer", value: PermissionRole.Viewer },
  { label: "Editor", value: PermissionRole.Editor },
  { label: "Owner", value: PermissionRole.Owner },
];
const OWNER_LABEL = "Can do everything";

function item(overrides: Partial<PermissionItem>, isCreator?: boolean): PermissionItemsType[number] {
  return {
    isCreator,
    permissionItem: { permissionId: "p1", type: "USER", id: "u1", role: "viewer", name: "Ann Lee", ...overrides },
  };
}

function mount(items: PermissionItemsType) {
  stubMatchMedia(false);
  const updatePermission = jest.fn();
  const deletePermission = jest.fn();
  const view = renderPage(
    <PermissionList
      ownerLabel={OWNER_LABEL}
      supportRoles={ROLES}
      permissionItems={items}
      updatePermission={updatePermission}
      deletePermission={deletePermission}
    />
  );
  return { ...view, updatePermission, deletePermission };
}

/** The name is the title of the avatar and of the name label: the row is the same for both. */
const rowOf = (name: string) => screen.getAllByTitle(name)[0].closest("li") as HTMLElement;

/** antd opens a select on mouse down and takes an option on click. */
async function choose(row: HTMLElement, label: string) {
  fireEvent.mouseDown(within(row).getByRole("combobox"));
  const option = await waitFor(() => {
    const found = Array.from(document.querySelectorAll(".ant-select-item-option")).find((o) => o.textContent === label);
    if (!found) throw new Error(`option ${label} is not shown`);
    return found;
  });
  fireEvent.click(option);
}

describe("[PermissionList]", () => {
  it("shows the heading and one row per item with its name", () => {
    mount([item({ name: "Ann Lee" }), item({ permissionId: "p2", id: "u2", name: "Bob Ray" })]);
    expect(screen.getByText("Members:")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText("Ann Lee")).toBeInTheDocument();
    expect(screen.getByText("Bob Ray")).toBeInTheDocument();
  });

  it("shows no rows for an empty list", () => {
    mount([]);
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });

  it("marks a group with a prefix and the creator with a tag", () => {
    mount([item({ type: "GROUP", name: "Team", id: "g1", permissionId: "pg" }), item({ name: "Ann Lee" }, true)]);
    expect(within(rowOf("Team")).getByText("[Group] Team")).toBeInTheDocument();
    expect(screen.getByText("Created by")).toBeInTheDocument();
  });

  it("shows the owner label instead of a role selector for the creator and for the workspace admins", () => {
    mount([
      item({ name: "Ann Lee" }, true),
      item({ type: "ORG_ADMIN", name: "Acme admins", permissionId: "orgAdmin", id: "orgAdmin", role: "owner" }),
      item({ name: "Bob Ray", permissionId: "p3", id: "u3" }),
    ]);
    expect(within(rowOf("Ann Lee")).getByText(OWNER_LABEL)).toBeInTheDocument();
    expect(within(rowOf("Acme admins")).getByText(OWNER_LABEL)).toBeInTheDocument();
    expect(within(rowOf("Ann Lee")).queryByRole("combobox")).not.toBeInTheDocument();
    expect(within(rowOf("Bob Ray")).getByRole("combobox")).toBeInTheDocument();
    expect(within(rowOf("Bob Ray")).queryByText(OWNER_LABEL)).not.toBeInTheDocument();
  });

  it("shows the initials of a user without an avatar and the avatar image of one with an avatar", () => {
    mount([item({ name: "Ann Lee" }), item({ name: "Bob Ray", permissionId: "p2", id: "u2", avatar: "avatar-1" })]);
    expect(rowOf("Ann Lee").querySelector("img")).not.toBeInTheDocument();
    expect(within(rowOf("Ann Lee")).getByText("AL")).toBeInTheDocument();
    const bob = rowOf("Bob Ray");
    expect(bob.querySelector("img")?.getAttribute("src")).toMatch(/\/assets\/avatar-1$/);
  });

  it("shows the current role of the member in the selector", () => {
    mount([item({ role: "editor", name: "Ann Lee" })]);
    expect(within(rowOf("Ann Lee")).getByText("Editor")).toBeInTheDocument();
  });

  it("updates the role with the id of the permission of the row", async () => {
    const { updatePermission, deletePermission } = mount([
      item({ name: "Ann Lee" }),
      item({ name: "Bob Ray", permissionId: "p2", id: "u2" }),
    ]);
    await choose(rowOf("Bob Ray"), "Owner");
    expect(updatePermission).toHaveBeenCalledTimes(1);
    expect(updatePermission).toHaveBeenCalledWith("p2", "owner");
    expect(deletePermission).not.toHaveBeenCalled();
  });

  it("removes the permission of the row through the remove entry", async () => {
    const { updatePermission, deletePermission } = mount([item({ name: "Ann Lee", permissionId: "p9" })]);
    await choose(rowOf("Ann Lee"), "Remove");
    expect(deletePermission).toHaveBeenCalledWith("p9");
    expect(updatePermission).not.toHaveBeenCalled();
  });
});
