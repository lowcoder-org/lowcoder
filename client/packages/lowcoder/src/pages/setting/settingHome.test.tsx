import { fireEvent, screen, within } from "@testing-library/react";
import { SettingHome } from "./settingHome";
import {
  makeUser,
  ORG_ID,
  renderSettingPage,
  SETTING_TIMEOUT_MS,
  spyHistoryPush,
  spyWindowOpen,
  userSlice,
} from "test/settingAdmin/settingAdmin.test.helpers";
import { restoreProperty } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";

// Every setting page is covered by its own suite. Here each is a marker, so the test sees which one the menu selects.
jest.mock("./organization", () => ({ Organization: () => <div data-testid="page-organization" /> }));
jest.mock("./permission", () => ({ __esModule: true, default: () => <div data-testid="page-permission" /> }));
jest.mock("./theme", () => ({ ThemeHome: () => <div data-testid="page-theme" /> }));
jest.mock("./advanced/AdvancedSetting", () => ({ AdvancedSetting: () => <div data-testid="page-advanced" /> }));
jest.mock("@lowcoder-ee/pages/setting/environments", () => ({ Environments: () => <div data-testid="page-environments" /> }));
jest.mock("@lowcoder-ee/pages/setting/appUsage", () => ({ AppUsage: () => <div data-testid="page-app-usage" /> }));
jest.mock("@lowcoder-ee/pages/setting/audit", () => ({ AuditLog: () => <div data-testid="page-audit" /> }));
jest.mock("@lowcoder-ee/pages/setting/branding", () => ({ Branding: () => <div data-testid="page-branding" /> }));
jest.mock("@lowcoder-ee/pages/setting/idSource", () => ({ IdSourceHome: () => <div data-testid="page-oauth-provider" /> }));
jest.mock("./subscriptions", () => ({ Subscription: () => <div data-testid="page-subscription" /> }));
jest.mock("./subscriptions/EnterpriseLicenses", () => ({ EnterpriseLicenses: () => <div data-testid="page-enterprise-licenses" /> }));
jest.mock("./EnterpriseEditionInfo", () => ({ EnterpriseEditionInfo: () => <div data-testid="page-enterprise-info" /> }));
jest.mock("./licenseRequestModal", () => ({
  LicenseRequestModal: ({ open, orgId, onClose }: { open: boolean; orgId: string; onClose: () => void }) => (
    <div data-testid="license-modal" data-open={String(open)} data-org={orgId}>
      <button type="button" onClick={onClose}>
        close license modal
      </button>
    </div>
  ),
}));

const SETTING_PATH = "/setting/:setting?";
const LOCATION_DESCRIPTOR = Object.getOwnPropertyDescriptor(window, "location");
const DOCS_URL = "https://docs.lowcoder.cloud/lowcoder-documentation/setup-and-run/lowcoder-enterprise-edition";
const ACTIVE_LICENSE = { ui: { enterprise: { enterprise: { eeActive: true, remainingAPICalls: 10 } } } };
const EXPIRED_LICENSE = { ui: { enterprise: { enterprise: { eeActive: true, remainingAPICalls: 0 } } } };

beforeEach(() => {
  restoreProperty(window, "location", LOCATION_DESCRIPTOR);
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { hostname: "lowcoder.example", origin: "https://lowcoder.example" },
  });
});

function renderHome(options: { role?: "admin" | "member"; route?: string; state?: object } = {}) {
  return renderSettingPage(<SettingHome />, {
    route: options.route ?? "/setting",
    path: SETTING_PATH,
    preloadedState: userSlice(makeUser(options.role ?? "admin"), options.state as any),
  });
}

const menuItem = (name: string) => screen.getByRole("menuitem", { name: new RegExp(name) });
const isDisabled = (name: string) => menuItem(name).getAttribute("aria-disabled") === "true";

describe("SettingHome page selection", () => {
  it(
    "shows the user groups page when the url names no setting",
    () => {
      renderHome();

      expect(screen.getByTestId("page-permission")).toBeInTheDocument();
      expect(screen.getAllByTestId(/^page-/)).toHaveLength(1);
      expect(menuItem("User Groups")).toHaveClass("ant-menu-item-selected");
    },
    SETTING_TIMEOUT_MS
  );

  it.each([
    ["organization", "page-organization"],
    ["oauth-provider", "page-oauth-provider"],
    ["permission", "page-permission"],
    ["theme", "page-theme"],
    ["advanced", "page-advanced"],
    ["environments", "page-environments"],
    ["app-usage", "page-app-usage"],
    ["audit", "page-audit"],
    ["branding", "page-branding"],
  ])(
    "shows exactly the %s page for that url segment",
    (segment, testId) => {
      renderHome({ route: `/setting/${segment}` });

      expect(screen.getByTestId(testId)).toBeInTheDocument();
      expect(screen.getAllByTestId(/^page-/)).toHaveLength(1);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the subscription page together with the enterprise licenses card",
    () => {
      renderHome({ route: "/setting/subscription" });

      expect(screen.getByTestId("page-subscription")).toBeInTheDocument();
      expect(screen.getByTestId("page-enterprise-licenses")).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the enterprise edition information under its own title",
    () => {
      renderHome({ route: "/setting/enterprise" });

      expect(screen.getByTestId("page-enterprise-info")).toBeInTheDocument();
      expect(screen.getByText("Enterprise Edition", { selector: "div,h1,h2,h3,span" })).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows no page for an unknown segment",
    () => {
      renderHome({ route: "/setting/does-not-exist" });

      expect(screen.queryAllByTestId(/^page-/)).toHaveLength(0);
    },
    SETTING_TIMEOUT_MS
  );
});

describe("SettingHome menu", () => {
  it(
    "navigates to the clicked setting",
    async () => {
      const push = spyHistoryPush();
      const user = setupUser();
      renderHome();

      await user.click(menuItem("Themes"));

      expect(push).toHaveBeenCalledWith("/setting/theme");
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "marks the page that is shown as selected, and only that one",
    () => {
      renderHome({ route: "/setting/advanced" });

      expect(menuItem("Advanced")).toHaveClass("ant-menu-item-selected");
      expect(menuItem("Themes")).not.toHaveClass("ant-menu-item-selected");
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "enables the admin-only entries for an administrator",
    () => {
      renderHome();

      for (const name of ["User Authentication", "Environments", "App Usage Logs", "Audit Logs", "Branding"]) {
        expect(isDisabled(name)).toBe(false);
      }
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "disables the admin-only entries for a member and keeps the others enabled",
    () => {
      renderHome({ role: "member" });

      for (const name of ["User Authentication", "Environments", "App Usage Logs", "Audit Logs", "Branding"]) {
        expect(isDisabled(name)).toBe(true);
      }
      for (const name of ["Workspaces", "User Groups", "Themes", "Advanced", "Subscriptions"]) {
        expect(isDisabled(name)).toBe(false);
      }
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "marks the premium entries while no license is active, and not while one is",
    () => {
      const { unmount } = renderHome();
      expect(within(menuItem("Audit Logs")).getByText("Premium")).toBeInTheDocument();
      expect(within(menuItem("Branding")).getByText("Premium")).toBeInTheDocument();
      unmount();

      renderHome({ state: ACTIVE_LICENSE });
      expect(within(menuItem("Audit Logs")).queryByText("Premium")).toBeNull();
      expect(within(menuItem("Branding")).queryByText("Premium")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "treats a license with no API calls left as inactive",
    () => {
      renderHome({ state: EXPIRED_LICENSE });

      expect(within(menuItem("Audit Logs")).getByText("Premium")).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );
});

describe("SettingHome enterprise notice", () => {
  it(
    "offers an administrator without a license to request one, opening the license dialog for the current organization",
    async () => {
      const user = setupUser();
      renderHome();
      expect(screen.getByTestId("license-modal")).toHaveAttribute("data-open", "false");
      expect(screen.getByTestId("license-modal")).toHaveAttribute("data-org", ORG_ID);

      await user.click(screen.getByRole("button", { name: "Upgrade to Enterprise" }));

      expect(screen.getByTestId("license-modal")).toHaveAttribute("data-open", "true");
      await user.click(screen.getByRole("button", { name: "close license modal" }));
      expect(screen.getByTestId("license-modal")).toHaveAttribute("data-open", "false");
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "opens the enterprise documentation in a new window without an opener",
    () => {
      const open = spyWindowOpen();
      renderHome();

      fireEvent.click(screen.getByRole("button", { name: "Enterprise Edition Details" }));

      expect(open).toHaveBeenCalledWith(DOCS_URL, "_blank", "noopener");
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows no notice to a member or when a license is active",
    () => {
      const { unmount } = renderHome({ role: "member" });
      expect(screen.queryByRole("button", { name: "Upgrade to Enterprise" })).toBeNull();
      unmount();

      renderHome({ state: ACTIVE_LICENSE });
      expect(screen.queryByRole("button", { name: "Upgrade to Enterprise" })).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "on the public cloud explains self-hosting instead, and mounts no license dialog",
    async () => {
      Object.defineProperty(window, "location", {
        configurable: true,
        value: { hostname: "app.lowcoder.cloud", origin: "https://app.lowcoder.cloud" },
      });
      const push = spyHistoryPush();
      const user = setupUser();
      renderHome();

      expect(screen.queryByRole("button", { name: "Upgrade to Enterprise" })).toBeNull();
      expect(screen.queryByTestId("license-modal")).toBeNull();

      await user.click(screen.getByRole("button", { name: /Enterprise Edition/ }));

      expect(push).toHaveBeenCalledWith("/setting/enterprise");
    },
    SETTING_TIMEOUT_MS
  );
});
