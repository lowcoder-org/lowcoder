import { screen } from "@testing-library/react";
import { Route } from "react-router-dom";
import { trans } from "i18n";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { fetchAPIUsageAction, fetchLastMonthAPIUsageAction } from "redux/reduxActions/orgActions";
import { stubMatchMedia } from "test/browser.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { createTestStore, PreloadedState, renderPage } from "test/pageHarness.test.helpers";
import { COMPONENT_TEST_TIMEOUT_MS, componentTest, removeHubspotScriptAfterTest, makeEnvironment } from "test/environments/environments.test.helpers";
import { Environments } from "./index";

const label = (key: string) => trans(key);
const ORG_ID = "org-1";
const DEPLOYMENT_ID = "deployment-xyz";

type Seed = { eeActive?: boolean; remainingAPICalls?: number; apiUsage?: number; lastMonthApiUsage?: number };

/** The page with a store whose dispatch is recorded; `ui.enterprise`, `ui.org`, `ui.config` and the user are seeded. */
function renderEnvironments(seed: Seed = {}) {
  stubMatchMedia(false);
  removeHubspotScriptAfterTest();
  const preloadedState = {
    ui: {
      enterprise: { enterprise: { eeActive: seed.eeActive ?? false, remainingAPICalls: seed.remainingAPICalls ?? 0, eeLicenses: [] }, environments: [makeEnvironment({ environmentName: "Staging" })] },
      org: { apiUsage: seed.apiUsage ?? 0, lastMonthApiUsage: seed.lastMonthApiUsage ?? 0 },
      config: { deploymentId: DEPLOYMENT_ID },
      users: { user: { currentOrgId: ORG_ID } },
    },
  } as unknown as PreloadedState;
  const { store } = createTestStore({ preloadedState, register: true });
  const dispatch = jest.spyOn(store, "dispatch");
  registerRestorer(() => dispatch.mockRestore());
  const view = renderPage(
    <Route path="/">
      <Environments />
    </Route>,
    { store }
  );
  return { ...view, dispatch };
}

describe("Environments settings entry", () => {
  componentTest("an active license with calls left shows the environments list", () => {
    renderEnvironments({ eeActive: true, remainingAPICalls: 10 });

    expect(screen.getByText("Staging")).toBeInTheDocument();
    expect(screen.queryByText(label("enterprise.EnvironmentsIntroTitle"))).not.toBeInTheDocument();
  });

  test.each([
    ["an inactive edition", { eeActive: false, remainingAPICalls: 10 }],
    ["an active edition with no calls left", { eeActive: true, remainingAPICalls: 0 }],
  ])("%s shows the promotion page instead of the list", (_name, seed) => {
    renderEnvironments(seed);

    expect(screen.getByText(label("enterprise.EnvironmentsIntroTitle"))).toBeInTheDocument();
    expect(screen.queryByText("Staging")).not.toBeInTheDocument();
  }, COMPONENT_TEST_TIMEOUT_MS);
});

describe("the promotion page", () => {
  componentTest("shows the description, use cases, features, three preview images and the pricing", () => {
    renderEnvironments();

    expect(screen.getByText(label("enterprise.EnvironmentsTitle"))).toBeInTheDocument();
    expect(screen.getByText(label("enterprise.EnvironmentsUseCasesTitle"))).toBeInTheDocument();
    expect(screen.getByText(label("enterprise.EnvironmentsFeature1"))).toBeInTheDocument();
    expect(screen.getByText(label("enterprise.PricingTitle"))).toBeInTheDocument();
    expect(screen.getByAltText("Enterprise Edition | Staging Environments in Lowcoder")).toBeInTheDocument();
    expect(screen.getByAltText("Enterprise Edition | Environments Workspaces")).toBeInTheDocument();
    expect(screen.getByAltText("Enterprise Edition | Environments Deploy App")).toBeInTheDocument();
  });

  componentTest("shows the deployment id of this installation", () => {
    renderEnvironments();

    expect(screen.getByText(label("enterprise.yourDeploymentID"))).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: DEPLOYMENT_ID })).toBeInTheDocument();
  });

  componentTest("asks for this month's and last month's API usage of the current organisation", () => {
    const { dispatch } = renderEnvironments();

    expect(dispatch).toHaveBeenCalledWith(fetchAPIUsageAction(ORG_ID));
    expect(dispatch).toHaveBeenCalledWith(fetchLastMonthAPIUsageAction(ORG_ID));
    expect(dispatch.mock.calls.map(([action]) => (action as { type: string }).type).sort()).toEqual(
      [ReduxActionTypes.FETCH_ORG_API_USAGE, ReduxActionTypes.FETCH_ORG_LAST_MONTH_API_USAGE].sort()
    );
  });

  componentTest("without usage figures both lines say the usage is loading", () => {
    renderEnvironments({ apiUsage: 0, lastMonthApiUsage: 0 });

    // both lines sit in one block, separated by a line break
    const block = document.querySelector(".section-content") as HTMLElement;
    expect(block.textContent?.split(label("enterprise.loadingApiUsage")).length).toBe(3);
  });

  componentTest("with usage figures both lines show them formatted with two decimals at most", () => {
    renderEnvironments({ apiUsage: 1234.5678, lastMonthApiUsage: 42 });

    const block = document.querySelector(".section-content") as HTMLElement;
    expect(block.textContent).toContain(`: 1,234.57 ${label("enterprise.apiUsage")}`);
    expect(block.textContent).toContain(`: 42 ${label("enterprise.apiUsage")}`);
    expect(block.textContent).not.toContain(label("enterprise.loadingApiUsage"));
  });
});
