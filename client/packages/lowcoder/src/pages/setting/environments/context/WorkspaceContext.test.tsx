import { act, screen, waitFor } from "@testing-library/react";
import { rejection, stubAxios } from "test/httpBoundary.test.helpers";
import {
  componentTest,
  ENVIRONMENT_API_URL,
  ENVIRONMENT_ID,
  makeEnvironment,
  renderEnvironmentsPage,
  silenceConsole,
} from "test/environments/environments.test.helpers";
import { SingleEnvironmentProvider } from "./SingleEnvironmentContext";
import { useWorkspaceContext, WorkspaceProvider } from "./WorkspaceContext";

const BY_ID_URL = `/api/plugins/enterprise/environments?environmentId=${ENVIRONMENT_ID}`;
const LICENSE_URL = `${ENVIRONMENT_API_URL}/api/plugins/enterprise/license`;
const ME_URL = `${ENVIRONMENT_API_URL}/api/users/me`;
const MANAGED_LIST_URL = "/api/plugins/enterprise/managed-obj/list";
const MANAGED_URL = "/api/plugins/enterprise/managed-obj";
const PAGE_PATH = "/environments/:envId/workspaces/:workspaceId";
const WORKSPACE_ROUTE = `/environments/${ENVIRONMENT_ID}/workspaces/o1`;
const ENVIRONMENT_ROUTES = { [BY_ID_URL]: { data: makeEnvironment() }, [LICENSE_URL]: { eeActive: true, remainingAPICalls: 5, eeLicenses: [] } };
const ORGS = {
  success: true,
  data: {
    orgAndRoles: [
      { role: "admin", org: { id: "o1", name: "Sales", state: "ACTIVE", gid: "g1", createTime: 1 } },
      { role: "admin", org: { id: "o2", name: "Ops", state: "ACTIVE", gid: "g2", createTime: 2 } },
    ],
  },
};
const managedRow = (objGid: string) => ({ id: "m", managedId: "mid", objGid, environmentId: ENVIRONMENT_ID, objType: "ORG" });
const bodyOf = (request: { body?: unknown }) => JSON.parse(String(request.body));

type ContextValue = ReturnType<typeof useWorkspaceContext>;
let latest: ContextValue;

function Probe() {
  const value = useWorkspaceContext();
  latest = value;
  return (
    <div>
      <span data-testid="loading">{String(value.isLoading)}</span>
      <span data-testid="workspace">{value.workspace ? `${value.workspace.name}:${String(value.workspace.managed)}` : "none"}</span>
      <span data-testid="error">{value.error ?? "no-error"}</span>
    </div>
  );
}

const renderWorkspace = (route = WORKSPACE_ROUTE, workspaceId?: string) =>
  renderEnvironmentsPage(
    <SingleEnvironmentProvider>
      <WorkspaceProvider workspaceId={workspaceId}>
        <Probe />
      </WorkspaceProvider>
    </SingleEnvironmentProvider>,
    { route, path: PAGE_PATH }
  );

const routes = (managed = [managedRow("g1")]) => ({
  get: { ...ENVIRONMENT_ROUTES, [ME_URL]: ORGS, [MANAGED_LIST_URL]: { data: managed } },
  post: { [MANAGED_URL]: {} },
  delete: { [MANAGED_URL]: {} },
});

describe("useWorkspaceContext", () => {
  componentTest("outside its provider it throws a descriptive error", () => {
    silenceConsole("error");
    const Naked = () => {
      useWorkspaceContext();
      return null;
    };

    expect(() => renderEnvironmentsPage(<Naked />)).toThrow("useWorkspaceContext must be used within a WorkspaceProvider");
  });
});

describe("WorkspaceProvider loading", () => {
  componentTest("provides the workspace of the route, flagged managed when a managed ORG object has its gid", async () => {
    const http = stubAxios(routes());

    renderWorkspace();

    await waitFor(() => expect(screen.getByTestId("workspace")).toHaveTextContent("Sales:true"));
    expect(screen.getByTestId("loading")).toHaveTextContent("false");
    expect(http.callsTo("get", MANAGED_LIST_URL)[0].params).toEqual({ environmentId: ENVIRONMENT_ID, objType: "ORG" });
  });

  componentTest("a workspace without a managed object is provided as unmanaged", async () => {
    stubAxios(routes([managedRow("g2")]));

    renderWorkspace();

    await waitFor(() => expect(screen.getByTestId("workspace")).toHaveTextContent("Sales:false"));
  });

  componentTest("the workspaceId prop wins over the route parameter", async () => {
    stubAxios(routes());

    renderWorkspace(WORKSPACE_ROUTE, "o2");

    await waitFor(() => expect(screen.getByTestId("workspace")).toHaveTextContent("Ops:false"));
  });

  componentTest("a workspace that the environment does not know shows 'Workspace not found' and the message", async () => {
    stubAxios(routes());
    const view = renderWorkspace(`/environments/${ENVIRONMENT_ID}/workspaces/missing`);

    await waitFor(() => expect(screen.getByTestId("error")).toHaveTextContent("Workspace not found"));

    expect(screen.getByTestId("workspace")).toHaveTextContent("none");
    expect(screen.getByTestId("loading")).toHaveTextContent("false");
    expect(view.messages.error).toHaveBeenCalledWith("Workspace not found");
  });

  componentTest("a failing managed-object lookup is reported as the workspace error", async () => {
    stubAxios({ ...routes(), get: { ...routes().get, [MANAGED_LIST_URL]: rejection(new Error("managed down")) } });
    const view = renderWorkspace();

    await waitFor(() => expect(screen.getByTestId("error")).toHaveTextContent("managed down"));

    expect(screen.getByTestId("workspace")).toHaveTextContent("none");
    // the managed-object service and the context both announce it
    expect(view.messages.error).toHaveBeenCalledWith("managed down");
  });

  componentTest("a rejection that is not an Error shows the generic fetch message", async () => {
    stubAxios({ ...routes(), get: { ...routes().get, [ME_URL]: rejection("x") } });
    silenceConsole("error");
    const view = renderWorkspace();

    await waitFor(() => expect(screen.getByTestId("error")).toHaveTextContent("Failed to fetch workspace"));

    expect(view.messages.error).toHaveBeenCalledWith("Failed to fetch workspace");
  });

  componentTest("without a workspace id in route or prop nothing is fetched", async () => {
    const http = stubAxios({ get: ENVIRONMENT_ROUTES });
    renderEnvironmentsPage(
      <SingleEnvironmentProvider>
        <WorkspaceProvider>
          <Probe />
        </WorkspaceProvider>
      </SingleEnvironmentProvider>,
      { route: `/environments/${ENVIRONMENT_ID}`, path: "/environments/:envId" }
    );

    // the environment arrives (its license is checked last), which is when a fetch of the workspace would start
    await waitFor(() => expect(http.callsTo("get", LICENSE_URL)).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId("loading")).toHaveTextContent("false"));

    expect(screen.getByTestId("workspace")).toHaveTextContent("none");
    expect(http.callsTo("get", ME_URL)).toEqual([]);
    expect(http.callsTo("get", MANAGED_LIST_URL)).toEqual([]);
  });

  componentTest("refreshWorkspace loads the workspace again", async () => {
    let managed = [managedRow("g1")];
    const http = stubAxios({ ...routes(), get: { ...routes().get, [MANAGED_LIST_URL]: () => ({ data: managed }) } });
    renderWorkspace();
    await waitFor(() => expect(screen.getByTestId("workspace")).toHaveTextContent("Sales:true"));

    managed = [];
    await act(async () => {
      await latest.refreshWorkspace();
    });

    expect(screen.getByTestId("workspace")).toHaveTextContent("Sales:false");
    expect(http.callsTo("get", ME_URL)).toHaveLength(2);
  });
});

describe("WorkspaceProvider toggleManagedStatus", () => {
  componentTest("checking posts the managed object for the workspace gid in this environment and flags the workspace", async () => {
    const http = stubAxios(routes([]));
    renderWorkspace();
    await waitFor(() => expect(screen.getByTestId("workspace")).toHaveTextContent("Sales:false"));

    let result: boolean | undefined;
    await act(async () => {
      result = await latest.toggleManagedStatus(true);
    });

    expect(result).toBe(true);
    expect(bodyOf(http.callsTo("post", MANAGED_URL)[0])).toEqual({ objGid: "g1", environmentId: ENVIRONMENT_ID, objType: "ORG" });
    expect(screen.getByTestId("workspace")).toHaveTextContent("Sales:true");
  });

  componentTest("unchecking deletes the managed object and flags the workspace unmanaged", async () => {
    const http = stubAxios(routes());
    renderWorkspace();
    await waitFor(() => expect(screen.getByTestId("workspace")).toHaveTextContent("Sales:true"));

    let result: boolean | undefined;
    await act(async () => {
      result = await latest.toggleManagedStatus(false);
    });

    expect(result).toBe(true);
    expect(http.callsTo("delete", MANAGED_URL)[0].params).toEqual({ objGid: "g1", environmentId: ENVIRONMENT_ID, objType: "ORG" });
    expect(screen.getByTestId("workspace")).toHaveTextContent("Sales:false");
  });

  componentTest("a failing request answers false, shows the message and keeps the flag", async () => {
    stubAxios({ ...routes([]), post: { [MANAGED_URL]: rejection(new Error("denied")) } });
    const view = renderWorkspace();
    await waitFor(() => expect(screen.getByTestId("workspace")).toHaveTextContent("Sales:false"));

    let result: boolean | undefined;
    await act(async () => {
      result = await latest.toggleManagedStatus(true);
    });

    expect(result).toBe(false);
    expect(view.messages.error).toHaveBeenCalledWith("denied");
    expect(screen.getByTestId("workspace")).toHaveTextContent("Sales:false");
  });

  componentTest("without a loaded workspace it answers false and requests nothing", async () => {
    const http = stubAxios(routes());
    renderWorkspace(`/environments/${ENVIRONMENT_ID}/workspaces/missing`);
    await waitFor(() => expect(screen.getByTestId("error")).toHaveTextContent("Workspace not found"));
    const callsBefore = http.calls().length;

    let result: boolean | undefined;
    await act(async () => {
      result = await latest.toggleManagedStatus(true);
    });

    expect(result).toBe(false);
    expect(http.calls()).toHaveLength(callsBefore);
  });
});
