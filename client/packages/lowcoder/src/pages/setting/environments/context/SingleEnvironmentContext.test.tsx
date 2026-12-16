import { act, screen, waitFor } from "@testing-library/react";
import { ReactNode } from "react";
import { rejection, stubAxios } from "test/httpBoundary.test.helpers";
import {
  componentFailing,
  componentTest,
  ENVIRONMENT_API_URL,
  ENVIRONMENT_ID,
  makeEnvironment,
  renderEnvironmentsPage,
  silenceConsole,
} from "test/environments/environments.test.helpers";
import { useSingleEnvironmentContext, SingleEnvironmentProvider } from "./SingleEnvironmentContext";

const ENVIRONMENTS_URL = "/api/plugins/enterprise/environments";
const BY_ID_URL = `${ENVIRONMENTS_URL}?environmentId=${ENVIRONMENT_ID}`;
const LICENSE_URL = `${ENVIRONMENT_API_URL}/api/plugins/enterprise/license`;
const ACTIVE_LICENSE = { eeActive: true, remainingAPICalls: 10, eeLicenses: [] };
const PAGE_PATH = "/environments/:envId";
const PAGE_ROUTE = `/environments/${ENVIRONMENT_ID}`;

type ContextValue = ReturnType<typeof useSingleEnvironmentContext>;
let latest: ContextValue;

/** Shows the context state as text and keeps the latest value for the test to call its functions. */
function Probe() {
  const value = useSingleEnvironmentContext();
  latest = value;
  return (
    <div>
      <span data-testid="loading">{String(value.isLoading)}</span>
      <span data-testid="name">{value.environment?.environmentName ?? "none"}</span>
      <span data-testid="error">{value.error ?? "no-error"}</span>
    </div>
  );
}

const renderProvider = (ui: ReactNode = <Probe />, options: { route?: string; path?: string } = { route: PAGE_ROUTE, path: PAGE_PATH }) =>
  renderEnvironmentsPage(<SingleEnvironmentProvider>{ui}</SingleEnvironmentProvider>, options);

const routesFor = (environment = makeEnvironment({ environmentName: "Staging" })) => ({
  get: { [BY_ID_URL]: { data: environment }, [LICENSE_URL]: ACTIVE_LICENSE },
});

describe("useSingleEnvironmentContext", () => {
  componentTest("outside its provider it throws a descriptive error", () => {
    silenceConsole("error");
    const Naked = () => {
      useSingleEnvironmentContext();
      return null;
    };

    expect(() => renderEnvironmentsPage(<Naked />)).toThrow("useSingleEnvironmentContext must be used within a SingleEnvironmentProvider");
  });
});

describe("SingleEnvironmentProvider loading", () => {
  componentTest("starts loading, then provides the environment of the :envId route parameter with its license status", async () => {
    const http = stubAxios(routesFor());

    renderProvider();

    expect(screen.getByTestId("loading")).toHaveTextContent("true");
    await waitFor(() => expect(screen.getByTestId("loading")).toHaveTextContent("false"));
    expect(screen.getByTestId("name")).toHaveTextContent("Staging");
    expect(screen.getByTestId("error")).toHaveTextContent("no-error");
    expect(latest.environment).toMatchObject({ environmentId: ENVIRONMENT_ID, isLicensed: true, licenseStatus: "licensed" });
    expect(http.callsTo("get", BY_ID_URL)).toHaveLength(1);
  });

  componentTest("the environmentId prop wins over the route parameter", async () => {
    const OTHER_URL = `${ENVIRONMENTS_URL}?environmentId=other`;
    const http = stubAxios({
      get: { [OTHER_URL]: { data: makeEnvironment({ environmentId: "other", environmentName: "Other" }) }, [LICENSE_URL]: ACTIVE_LICENSE },
    });

    renderEnvironmentsPage(
      <SingleEnvironmentProvider environmentId="other">
        <Probe />
      </SingleEnvironmentProvider>,
      { route: PAGE_ROUTE, path: PAGE_PATH }
    );

    await waitFor(() => expect(screen.getByTestId("name")).toHaveTextContent("Other"));
    expect(http.callsTo("get", BY_ID_URL)).toEqual([]);
  });

  componentTest("without any environment id nothing is fetched and loading ends with no environment", async () => {
    const http = stubAxios({});

    renderProvider(<Probe />, { route: "/", path: "/" });

    await waitFor(() => expect(screen.getByTestId("loading")).toHaveTextContent("false"));
    expect(screen.getByTestId("name")).toHaveTextContent("none");
    expect(http.calls()).toEqual([]);
  });

  componentTest("a failing request ends loading with the error message and no environment", async () => {
    stubAxios({ get: { [BY_ID_URL]: rejection(new Error("not reachable")) } });
    silenceConsole("error");

    renderProvider();

    await waitFor(() => expect(screen.getByTestId("error")).toHaveTextContent("not reachable"));
    expect(screen.getByTestId("loading")).toHaveTextContent("false");
    expect(screen.getByTestId("name")).toHaveTextContent("none");
  });

  componentTest("a rejection that is not an Error gives the generic message", async () => {
    stubAxios({ get: { [BY_ID_URL]: rejection("x") } });
    silenceConsole("error");

    renderProvider();

    await waitFor(() => expect(screen.getByTestId("error")).toHaveTextContent("Environment not found or failed to load"));
  });

  componentTest("refreshEnvironment loads the environment again", async () => {
    let name = "First";
    const http = stubAxios({
      get: { [BY_ID_URL]: () => ({ data: makeEnvironment({ environmentName: name }) }), [LICENSE_URL]: ACTIVE_LICENSE },
    });
    renderProvider();
    await waitFor(() => expect(screen.getByTestId("name")).toHaveTextContent("First"));

    name = "Second";
    await act(async () => {
      await latest.refreshEnvironment();
    });

    expect(screen.getByTestId("name")).toHaveTextContent("Second");
    expect(http.callsTo("get", BY_ID_URL)).toHaveLength(2);
  });
});

describe("SingleEnvironmentProvider updateEnvironmentData", () => {
  const UPDATE = { environmentName: "Renamed", isMaster: false };

  componentTest("puts the update, announces it, reloads the environment and asks the store to refresh the list", async () => {
    let name = "Staging";
    const updated = makeEnvironment({ environmentName: "Renamed" });
    const http = stubAxios({
      get: { [BY_ID_URL]: () => ({ data: makeEnvironment({ environmentName: name }) }), [LICENSE_URL]: ACTIVE_LICENSE },
      put: { [ENVIRONMENTS_URL]: updated },
    });
    const view = renderProvider();
    await waitFor(() => expect(screen.getByTestId("name")).toHaveTextContent("Staging"));
    expect(view.store.getState().ui.enterprise.environmentsLoading).toBe(false);

    name = "Renamed";
    let result: unknown;
    await act(async () => {
      result = await latest.updateEnvironmentData(UPDATE);
    });

    expect(result).toEqual(updated);
    expect(http.callsTo("put", ENVIRONMENTS_URL)[0].params).toEqual({ environmentId: ENVIRONMENT_ID });
    expect(JSON.parse(String(http.callsTo("put", ENVIRONMENTS_URL)[0].body)).environment_name).toBe("Renamed");
    expect(view.messages.success).toHaveBeenCalledWith("Environment updated successfully");
    expect(screen.getByTestId("name")).toHaveTextContent("Renamed");
    // the redux FETCH_ENVIRONMENTS action marks the list as loading (no saga runs in this render)
    expect(view.store.getState().ui.enterprise.environmentsLoading).toBe(true);
  });

  componentTest("without a loaded environment it refuses with 'No environment selected'", async () => {
    stubAxios({});
    const view = renderProvider(<Probe />, { route: "/", path: "/" });
    await waitFor(() => expect(screen.getByTestId("loading")).toHaveTextContent("false"));

    await act(async () => {
      await expect(latest.updateEnvironmentData(UPDATE)).rejects.toThrow("No environment selected");
    });

    // the guard sits before the try block: nothing is requested and no message is shown
    expect(view.messages.error).not.toHaveBeenCalled();
  });

  describe("when the update request fails", () => {
    let view: ReturnType<typeof renderProvider>;
    const failure = new Error("denied");

    beforeEach(async () => {
      stubAxios({ ...routesFor(), put: { [ENVIRONMENTS_URL]: rejection(failure) } });
      view = renderProvider();
      await waitFor(() => expect(screen.getByTestId("name")).toHaveTextContent("Staging"));
      // the update runs once, in ordinary setup: it must reject with the original error for every test below
      await act(async () => {
        await expect(latest.updateEnvironmentData(UPDATE)).rejects.toBe(failure);
      });
    });

    componentTest("the original error was rethrown, the message shown and the environment kept (precondition, holds before and after a fix)", () => {
      expect(view.messages.error).toHaveBeenCalledWith("denied");
      expect(view.messages.success).not.toHaveBeenCalled();
      expect(screen.getByTestId("name")).toHaveTextContent("Staging");
    });

    // COV-DEF-228: the failure is announced twice, once by the service and once by the context (plans/coverage-defects.md)
    componentFailing("COV-DEF-228 the user sees the error message once", () => {
      expect(view.messages.error).toHaveBeenCalledTimes(1);
    });
  });

  componentTest("a rejection that is not an Error shows the generic update message once more", async () => {
    stubAxios({ ...routesFor(), put: { [ENVIRONMENTS_URL]: rejection("x") } });
    const view = renderProvider();
    await waitFor(() => expect(screen.getByTestId("name")).toHaveTextContent("Staging"));

    await act(async () => {
      await expect(latest.updateEnvironmentData(UPDATE)).rejects.toBe("x");
    });

    expect(view.messages.error).toHaveBeenLastCalledWith("Failed to update environment");
  });
});
