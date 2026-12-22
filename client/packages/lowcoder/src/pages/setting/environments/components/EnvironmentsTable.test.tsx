import { render, screen, within } from "@testing-library/react";
import { trans } from "i18n";
import { stubMatchMedia, stubExecCommandCopy } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { COMPONENT_TEST_TIMEOUT_MS, componentTest, makeEnvironment, spyWindowOpen } from "test/environments/environments.test.helpers";
import EnvironmentsTable from "./EnvironmentsTable";

const AUDIT_URL_PREFIX = "/setting/audit?environmentId=";
const MANY_ENVIRONMENTS = 11;

const renderTable = (environments = [makeEnvironment()], onRowClick = jest.fn()) => {
  render(<EnvironmentsTable environments={environments} loading={false} onRowClick={onRowClick} />);
  return onRowClick;
};

/** The card (clickable `.ant-card`) of the environment with this name. */
const cardOf = (name: string) => screen.getByText(name).closest(".ant-card") as HTMLElement;

describe("EnvironmentsTable", () => {
  // antd's grid asks the window for media queries, which jsdom lacks
  beforeEach(() => stubMatchMedia(false));

  componentTest("without environments it renders nothing", () => {
    const { container } = render(<EnvironmentsTable environments={[]} loading={false} onRowClick={jest.fn()} />);

    expect(container).toBeEmptyDOMElement();
  });

  componentTest("shows one card per environment with name, stage, id and master flag", () => {
    renderTable([
      makeEnvironment({ environmentId: "env-a", environmentName: "Alpha", environmentType: "dev", isMaster: true }),
      makeEnvironment({ environmentId: "env-b", environmentName: "Beta", environmentType: "PROD", isMaster: false }),
    ]);

    const alpha = within(cardOf("Alpha"));
    expect(alpha.getByText("DEV")).toBeInTheDocument();
    expect(alpha.getByText("env-a")).toBeInTheDocument();
    expect(alpha.getByText(trans("environments.yes"))).toBeInTheDocument();
    expect(alpha.getByRole("img", { name: "star" })).toBeInTheDocument();
    const beta = within(cardOf("Beta"));
    expect(beta.getByText("PROD")).toBeInTheDocument();
    expect(beta.getByText(trans("environments.no"))).toBeInTheDocument();
    expect(beta.queryByRole("img", { name: "star" })).not.toBeInTheDocument();
  });

  componentTest("an environment without name and type shows the placeholder name and the TEST stage", () => {
    renderTable([makeEnvironment({ environmentName: undefined, environmentType: undefined })]);

    expect(screen.getByText(trans("environments.unnamedEnvironment"))).toBeInTheDocument();
    expect(screen.getByText("TEST")).toBeInTheDocument();
  });

  test.each([
    ["checking", "environments.licenseStatus_checking"],
    ["licensed", "environments.licenseStatus_licensed"],
    ["unlicensed", "environments.licenseStatus_unlicensed"],
    ["error", "environments.licenseStatus_error"],
    [undefined, "environments.licenseStatus_unknown"],
  ] as const)("license status %s is shown as its translated text", (status, key) => {
    renderTable([makeEnvironment({ licenseStatus: status, isLicensed: true })]);

    // once in the tag at the top and once in the license row
    expect(screen.getAllByText(trans(key))).toHaveLength(2);
  }, COMPONENT_TEST_TIMEOUT_MS);

  componentTest("the avatar colour follows the stage: fixed for the four known ones, stable for others", () => {
    renderTable([
      makeEnvironment({ environmentId: "1", environmentName: "p", environmentType: "PROD" }),
      makeEnvironment({ environmentId: "2", environmentName: "q", environmentType: "preprod" }),
      makeEnvironment({ environmentId: "3", environmentName: "r", environmentType: "TEST" }),
      makeEnvironment({ environmentId: "4", environmentName: "s", environmentType: "DEV" }),
      makeEnvironment({ environmentId: "5", environmentName: "t", environmentType: "sandbox" }),
      makeEnvironment({ environmentId: "6", environmentName: "u", environmentType: "sandbox" }),
    ]);

    const colour = (name: string) => (cardOf(name).querySelector(".ant-avatar") as HTMLElement).style.backgroundColor;
    expect([colour("p"), colour("q"), colour("r"), colour("s")]).toEqual([
      "rgb(245, 34, 45)",
      "rgb(250, 140, 22)",
      "rgb(114, 46, 209)",
      "rgb(24, 144, 255)",
    ]);
    // an unknown stage gets a hash colour: the same for the same text and not one of the four fixed ones
    expect(colour("t")).toBe(colour("u"));
    expect(colour("t")).not.toBe("");
    expect(["rgb(245, 34, 45)", "rgb(250, 140, 22)", "rgb(114, 46, 209)", "rgb(24, 144, 255)"]).not.toContain(colour("t"));
  });

  componentTest("clicking a card hands its environment to onRowClick", async () => {
    const user = setupUser();
    const env = makeEnvironment({ environmentName: "Alpha" });
    const onRowClick = renderTable([env]);

    await user.click(cardOf("Alpha"));

    expect(onRowClick).toHaveBeenCalledTimes(1);
    expect(onRowClick).toHaveBeenCalledWith(env);
  });

  describe("a licensed environment", () => {
    componentTest("links to its frontend without the protocol, and the link does not open the card", async () => {
      const user = setupUser();
      const onRowClick = renderTable([makeEnvironment({ environmentFrontendUrl: "https://app.example.com" })]);

      const link = screen.getByRole("link", { name: /app\.example\.com/ });
      expect(link).toHaveAttribute("href", "https://app.example.com");
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
      expect(link.textContent).not.toContain("https://");

      await user.click(link);

      expect(onRowClick).not.toHaveBeenCalled();
    });

    componentTest("the audit button opens the audit page of the environment in a new tab without opening the card", async () => {
      const user = setupUser();
      const open = spyWindowOpen();
      const onRowClick = renderTable([makeEnvironment({ environmentId: "env-a", environmentName: "Alpha" })]);

      await user.click(within(cardOf("Alpha")).getByRole("button", { name: /audit/i }));

      expect(open).toHaveBeenCalledWith(`${AUDIT_URL_PREFIX}env-a`, "_blank");
      expect(onRowClick).not.toHaveBeenCalled();
    });

    componentTest("the id can be copied", async () => {
      const copy = stubExecCommandCopy();
      const user = setupUser();
      renderTable([makeEnvironment({ environmentId: "env-a", environmentName: "Alpha" })]);

      await user.click(within(cardOf("Alpha")).getByRole("button", { name: /copy/i }));

      expect(copy.copied()).toEqual(["env-a"]);
    });

    componentTest("shows the API usage of its license details", () => {
      renderTable([
        makeEnvironment({
          licenseDetails: { eeActive: true, remainingAPICalls: 100, eeLicenses: [], totalAPICallsLimit: 1000, apiCallsUsage: 90 },
        }),
      ]);

      expect(screen.getByText(trans("environments.apiCalls"))).toBeInTheDocument();
      expect(screen.getByText(trans("environments.percentUsed", { percent: 90 }))).toBeInTheDocument();
      expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "90");
    });

    componentTest("license details without a usage figure show 0 % used", () => {
      renderTable([makeEnvironment({ licenseDetails: { eeActive: true, remainingAPICalls: 1, eeLicenses: [] } })]);

      expect(screen.getByText(trans("environments.percentUsed", { percent: 0 }))).toBeInTheDocument();
    });

    componentTest("without a frontend URL the domain shows a dash", () => {
      renderTable([makeEnvironment({ environmentFrontendUrl: undefined })]);

      expect(screen.getByText("—")).toBeInTheDocument();
      expect(screen.queryByRole("link")).not.toBeInTheDocument();
    });

    componentTest("without license details no API usage block is drawn", () => {
      renderTable([makeEnvironment({ licenseDetails: undefined })]);

      expect(screen.queryByText(trans("environments.apiCalls"))).not.toBeInTheDocument();
    });
  });

  describe("an environment whose license is explicitly false", () => {
    const unlicensed = () => makeEnvironment({ isLicensed: false, licenseStatus: "unlicensed", environmentName: "Locked", environmentFrontendUrl: "https://locked.example.com" });

    componentTest("shows a badge, no audit button, no copy button and the domain as plain text", () => {
      renderTable([unlicensed()]);

      const card = within(cardOf("Locked"));
      // the badge adds a third occurrence of the status text
      expect(card.getAllByText(trans("environments.licenseStatus_unlicensed"))).toHaveLength(3);
      expect(card.queryByRole("button", { name: /audit/i })).not.toBeInTheDocument();
      expect(card.queryByRole("button", { name: /copy/i })).not.toBeInTheDocument();
      expect(card.queryByRole("link")).not.toBeInTheDocument();
      expect(card.getByText("locked.example.com")).toBeInTheDocument();
    });

    componentTest("the card can still be opened", async () => {
      const user = setupUser();
      const env = unlicensed();
      const onRowClick = renderTable([env]);

      await user.click(cardOf("Locked"));

      expect(onRowClick).toHaveBeenCalledWith(env);
    });
  });

  componentTest("more than ten environments add the 'showing all' note with the count", () => {
    renderTable(Array.from({ length: MANY_ENVIRONMENTS }, (_, index) => makeEnvironment({ environmentId: `env-${index}`, environmentName: `Env ${index}` })));

    expect(screen.getByText(trans("environments.showingAllEnvironments", { count: MANY_ENVIRONMENTS }))).toBeInTheDocument();
  });

  componentTest("exactly ten environments show no note", () => {
    renderTable(Array.from({ length: 10 }, (_, index) => makeEnvironment({ environmentId: `env-${index}`, environmentName: `Env ${index}` })));

    expect(screen.queryByText(trans("environments.showingAllEnvironments", { count: 10 }))).not.toBeInTheDocument();
  });
});
