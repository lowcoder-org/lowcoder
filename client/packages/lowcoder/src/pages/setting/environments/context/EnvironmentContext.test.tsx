import { screen, waitFor } from "@testing-library/react";
import { axiosError, failure, rejection, stubAxios } from "test/httpBoundary.test.helpers";
import {
  componentFailing,
  componentTest,
  ENVIRONMENT_API_URL,
  makeEnvironment,
  renderEnvironmentsPage,
  silenceConsole,
} from "test/environments/environments.test.helpers";
import { act } from "@testing-library/react";
import { EnvironmentProvider, useEnvironmentContext } from "./EnvironmentContext";

// EnvironmentContext.tsx has no importer in the application (COV-DEAD-047, rejected nowhere: confirmed by grep); it is
// still tested so that its behaviour is pinned if it is ever used again.

const LIST_URL = "/api/plugins/enterprise/environments/list";
const LICENSE_URL = `${ENVIRONMENT_API_URL}/api/plugins/enterprise/license`;
const ACTIVE_LICENSE = { eeActive: true, remainingAPICalls: 10, eeLicenses: [] };

type ContextValue = ReturnType<typeof useEnvironmentContext>;
let latest: ContextValue;

function Probe() {
  const value = useEnvironmentContext();
  latest = value;
  return (
    <div>
      <span data-testid="loading">{String(value.isLoading)}</span>
      <span data-testid="names">{value.environments.map((env) => env.environmentName).join(",") || "none"}</span>
      <span data-testid="error">{value.error ?? "no-error"}</span>
    </div>
  );
}

const renderProvider = () =>
  renderEnvironmentsPage(
    <EnvironmentProvider>
      <Probe />
    </EnvironmentProvider>
  );

describe("useEnvironmentContext", () => {
  componentTest("outside its provider it throws a descriptive error", () => {
    silenceConsole("error");
    const Naked = () => {
      useEnvironmentContext();
      return null;
    };

    expect(() => renderEnvironmentsPage(<Naked />)).toThrow("useEnvironmentContext must be used within an EnvironmentProvider");
  });
});

describe("EnvironmentProvider", () => {
  componentTest("starts loading and provides the environments with their license status", async () => {
    stubAxios({
      get: {
        [LIST_URL]: { data: [makeEnvironment({ environmentName: "A" }), makeEnvironment({ environmentId: "b", environmentName: "B" })] },
        [LICENSE_URL]: ACTIVE_LICENSE,
      },
    });

    renderProvider();

    expect(screen.getByTestId("loading")).toHaveTextContent("true");
    await waitFor(() => expect(screen.getByTestId("loading")).toHaveTextContent("false"));
    expect(screen.getByTestId("names")).toHaveTextContent("A,B");
    expect(latest.environments.every((env) => env.licenseStatus === "licensed")).toBe(true);
  });

  componentTest("refreshEnvironments loads the list again", async () => {
    let rows = [makeEnvironment({ environmentName: "A" })];
    const http = stubAxios({ get: { [LIST_URL]: () => ({ data: rows }), [LICENSE_URL]: ACTIVE_LICENSE } });
    renderProvider();
    await waitFor(() => expect(screen.getByTestId("names")).toHaveTextContent("A"));

    rows = [makeEnvironment({ environmentName: "C" })];
    await act(async () => {
      await latest.refreshEnvironments();
    });

    expect(screen.getByTestId("names")).toHaveTextContent("C");
    expect(http.callsTo("get", LIST_URL)).toHaveLength(2);
  });

  describe("when loading the list fails", () => {
    let view: ReturnType<typeof renderProvider>;
    let log: jest.SpyInstance;

    beforeEach(async () => {
      stubAxios({ get: { [LIST_URL]: failure(axiosError(500)) } });
      log = silenceConsole("error");
      view = renderProvider();
      // the failure has been handled once loading is over: ordinary setup, so a timeout here fails the test for real
      await waitFor(() => expect(screen.getByTestId("loading")).toHaveTextContent("false"));
    });

    componentTest("loading ends, the message is shown and the list stays empty (precondition, holds before and after a fix)", () => {
      expect(screen.getByTestId("names")).toHaveTextContent("none");
      expect(view.messages.error).toHaveBeenCalledWith("Request failed with status code 500");
      expect(log).toHaveBeenCalledWith("Error fetching environments:", expect.anything());
    });

    // COV-DEF-229: the context has an `error` field but the failure never reaches it (plans/coverage-defects.md)
    componentFailing("COV-DEF-229 the error field carries the failure message", () => {
      expect(screen.getByTestId("error")).toHaveTextContent("Request failed with status code 500");
    });
  });

  componentTest("a rejection that is not an Error shows the generic message", async () => {
    stubAxios({ get: { [LIST_URL]: rejection("x") } });
    silenceConsole("error");
    const view = renderProvider();

    await waitFor(() => expect(screen.getByTestId("loading")).toHaveTextContent("false"));

    // the service itself only logs; the context turns the non-Error into its own text
    expect(view.messages.error).toHaveBeenCalledWith("Failed to fetch environments");
  });
});
