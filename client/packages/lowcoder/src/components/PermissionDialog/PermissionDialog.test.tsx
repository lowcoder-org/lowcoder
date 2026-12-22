import { useState } from "react";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { stubMatchMedia } from "test/browser.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { renderPage } from "test/pageHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { PermissionDialog } from "./PermissionDialog";
import { PermissionRole } from "./Permission";

const APP_ID = "app-1";
const AVAILABLE_URL = `/applications/${APP_ID}/groups-members/available`;
const ROLES = [
  { label: "Viewer", value: PermissionRole.Viewer },
  { label: "Owner", value: PermissionRole.Owner },
];
const ITEMS = [
  { permissionItem: { permissionId: "p1", id: "u1", type: "USER" as const, role: "viewer" as const, name: "Ann Lee" } },
  { isCreator: true, permissionItem: { permissionId: "p2", id: "u2", type: "USER" as const, role: "owner" as const, name: "Bob Ray" } },
];

type Props = Partial<Parameters<typeof PermissionDialog>[0]>;

const CY = { type: "User", data: { userId: "u9", name: "Cy Dee" } };

function mount(props: Props = {}, available: unknown[] = [CY]) {
  stubMatchMedia(false);
  const http = stubApi({ get: { [AVAILABLE_URL]: { data: available } } });
  const onVisibleChange = jest.fn();
  const addPermission = jest.fn();
  const view = renderPage(
    <PermissionDialog
      title="Share"
      ownerLabel="Owner of it"
      visible
      onVisibleChange={onVisibleChange}
      permissionItems={ITEMS}
      supportRoles={ROLES}
      addPermission={addPermission}
      updatePermission={jest.fn()}
      deletePermission={jest.fn()}
      {...props}
    />,
    { preloadedState: { ui: { application: { currentApplication: { applicationId: APP_ID } } } } as any }
  );
  return { ...view, http, onVisibleChange, addPermission, user: setupUser() };
}

describe("[PermissionDialog]", () => {
  it("renders nothing while it is not visible", () => {
    mount({ visible: false });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows the title and the permission list in the first step", () => {
    mount();
    expect(screen.getByText("Share")).toBeInTheDocument();
    expect(screen.getByText("Members:")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("wraps the list with the body renderer it is given", () => {
    mount({ viewBodyRender: (list) => <section aria-label="wrapped">{list}</section> });
    expect(within(screen.getByLabelText("wrapped")).getAllByRole("listitem")).toHaveLength(2);
  });

  it("shows no footer unless a footer renderer is given", () => {
    mount();
    expect(screen.queryByRole("button", { name: "Next" })).not.toBeInTheDocument();
  });

  it("gives the footer renderer the primary modal props and the step controls", async () => {
    const viewFooterRender = jest.fn((_primary: any, step: any) => <button onClick={step.next}>to the add step</button>);
    const primaryModelProps = { marker: "primary" };
    const { user } = mount({ viewFooterRender, primaryModelProps });
    expect(viewFooterRender).toHaveBeenCalledWith(primaryModelProps, expect.objectContaining({ go: expect.any(Function), back: expect.any(Function), next: expect.any(Function) }));
    await user.click(screen.getByRole("button", { name: "to the add step" }));
    expect(screen.getByText("Add members")).toBeInTheDocument();
    expect(screen.queryByText("Share")).not.toBeInTheDocument();
  });

  describe("the add step", () => {
    async function openAddStep() {
      const result = mount({ viewFooterRender: (_p, step) => <button onClick={step.next}>go add</button> });
      await result.user.click(screen.getByRole("button", { name: "go add" }));
      return result;
    }

    it("shows the member search and goes back to the list on cancel", async () => {
      const { user } = await openAddStep();
      expect(screen.getByText("Search for members or groups:")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: /Cancel/ }));
      expect(screen.getByText("Share")).toBeInTheDocument();
    });

    it("hands the chosen members to addPermission with a way back, and returns to the list when it is used", async () => {
      jest.useFakeTimers();
      try {
        const { addPermission } = mount({ viewFooterRender: (_p, step) => <button onClick={step.next}>go add</button> });
        fireEvent.click(screen.getByRole("button", { name: "go add" }));
        await act(async () => {
          jest.advanceTimersByTime(500);
        });
        await act(async () => {
          await Promise.resolve();
        });
        const option = Array.from(document.querySelectorAll(".ant-select-item-option")).find((o) => o.textContent?.includes("Cy Dee"))!;
        fireEvent.click(option);
        fireEvent.click(screen.getByRole("button", { name: /Finish/ }));
        expect(addPermission).toHaveBeenCalledWith(["u9"], [], "viewer", expect.any(Function));
        expect(screen.queryByText("Share")).not.toBeInTheDocument();

        act(() => addPermission.mock.calls[0][3]());
        expect(screen.getByText("Share")).toBeInTheDocument();
      } finally {
        jest.useRealTimers();
      }
    });

    it("leaves out the members that are already in the list and offers the others", async () => {
      jest.useFakeTimers();
      try {
        mount(
          {
            viewFooterRender: (_p, step) => <button onClick={step.next}>go add</button>,
            permissionItems: [{ permissionItem: { permissionId: "p", id: "u9", type: "User" as any, role: "viewer", name: "Cy Dee" } }],
          },
          [CY, { type: "User", data: { userId: "u5", name: "Eve Fox" } }]
        );
        fireEvent.click(screen.getByRole("button", { name: "go add" }));
        await act(async () => {
          jest.advanceTimersByTime(500);
        });
        await act(async () => {
          await Promise.resolve();
        });
        const offered = Array.from(document.querySelectorAll(".ant-select-item-option")).map((o) => o.textContent);
        expect(offered).toHaveLength(1);
        expect(offered[0]).toContain("Eve Fox");
      } finally {
        jest.useRealTimers();
      }
    });
  });

  it("closes through the close icon and starts at the list when it is opened again", async () => {
    stubMatchMedia(false);
    stubApi({ get: { [AVAILABLE_URL]: { data: [CY] } } });
    const onVisibleChange = jest.fn();
    function Host() {
      const [visible, setVisible] = useState(true);
      return (
        <>
          <button onClick={() => setVisible(true)}>reopen</button>
          <PermissionDialog
            title="Share"
            ownerLabel="Owner of it"
            visible={visible}
            onVisibleChange={(v) => {
              onVisibleChange(v);
              setVisible(v);
            }}
            permissionItems={ITEMS}
            supportRoles={ROLES}
            addPermission={jest.fn()}
            updatePermission={jest.fn()}
            deletePermission={jest.fn()}
            viewFooterRender={(_p, step) => <button onClick={step.next}>go add</button>}
          />
        </>
      );
    }
    renderPage(<Host />, { preloadedState: { ui: { application: { currentApplication: { applicationId: APP_ID } } } } as any });
    const user = setupUser();
    await user.click(screen.getByRole("button", { name: "go add" }));
    expect(screen.getByText("Add members")).toBeInTheDocument();
    await user.click(screen.getAllByText("icon-close.svg")[0]);
    expect(onVisibleChange).toHaveBeenCalledWith(false);
    // the dialog is gone (or hidden), not only switched back to the list
    await waitFor(() => {
      for (const text of ["Add members", "Share"]) {
        const shown = screen.queryByText(text);
        if (shown) {
          expect(shown).not.toBeVisible();
        }
      }
    });

    await user.click(screen.getByRole("button", { name: "reopen" }));
    expect(await screen.findByText("Share")).toBeInTheDocument();
    expect(screen.queryByText("Add members")).not.toBeInTheDocument();
  });

  it("uses the organization context for the member search when it is given", async () => {
    jest.useFakeTimers();
    try {
      const http = stubApi({
        get: {
          "/organizations/org-7/members": { data: { members: [{ userId: "u5", name: "Eve Fox" }] } },
          "/groups/list": { data: [] },
        },
      });
      stubMatchMedia(false);
      renderPage(
        <PermissionDialog
          title="Access"
          ownerLabel="Owner"
          visible
          onVisibleChange={jest.fn()}
          permissionItems={[]}
          supportRoles={ROLES}
          addPermission={jest.fn()}
          updatePermission={jest.fn()}
          deletePermission={jest.fn()}
          contextType="organization"
          organizationId="org-7"
          viewFooterRender={(_p, step) => <button onClick={step.next}>go add</button>}
        />
      );
      fireEvent.click(screen.getByRole("button", { name: "go add" }));
      await act(async () => {
        jest.advanceTimersByTime(500);
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(http.callsTo("get", "/organizations/org-7/members")).toHaveLength(1);
      expect(document.querySelectorAll(".ant-select-item-option")).toHaveLength(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
