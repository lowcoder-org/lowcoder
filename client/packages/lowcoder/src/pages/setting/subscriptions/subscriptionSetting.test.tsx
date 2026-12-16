import { screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { SubscriptionProductsEnum, InitSubscriptionProducts } from "constants/subscriptionConstants";
import { setupUser } from "test/user.test.helpers";
import {
  makeUser,
  ORG_ID,
  OTHER_ORG_ID,
  renderSettingPage,
  SETTING_TIMEOUT_MS,
  silenceConsole,
  spyWindowOpen,
  userSlice,
} from "test/settingAdmin/settingAdmin.test.helpers";
import { SubscriptionSetting } from "./subscriptionSetting";

// The subscription context is fed by Stripe flows through a private axios instance (api/subscriptionApi): the page is
// tested against the values the context gives it, the portal call is replaced at the module edge. Both have their own tests.
let mockContext: Record<string, unknown>;
let mockPortalSession: jest.Mock;
let mockSeatSyncFailedOrgId: string | null;
jest.mock("@lowcoder-ee/util/context/SubscriptionContext", () => ({
  useSubscriptionContext: () => mockContext,
}));
jest.mock("@lowcoder-ee/api/subscriptionApi", () => ({
  getCustomerPortalSession: (...args: unknown[]) => mockPortalSession(...args),
}));
jest.mock("util/workspaceSeatSync", () => ({
  useSeatSyncFailure: () => mockSeatSyncFailedOrgId,
}));

const CUSTOMER = { id: "cus_12345" };
const PORTAL_URL = "https://billing.stripe.com/session/abc";

const baseContext = (overrides: Record<string, unknown> = {}) => ({
  admin: "admin",
  customer: CUSTOMER,
  products: InitSubscriptionProducts.map((product) => ({ ...product, checkoutLink: "https://checkout.stripe.com/x", checkoutLinkDataLoaded: true })),
  subscriptionProducts: [
    { id: `prod_${SubscriptionProductsEnum.SUPPORT}`, name: "Support & SLA", description: "Help when stuck", images: [] },
    { id: `prod_${SubscriptionProductsEnum.AIROBOT}`, name: "AI Robot", description: "Builds apps", images: ["https://cdn.example.com/robot.png"] },
  ],
  isCreatingCustomer: false,
  customerDataError: false,
  subscriptionDataError: undefined,
  checkoutLinkDataError: false,
  subscriptionProductsLoading: false,
  ...overrides,
});

beforeEach(() => {
  mockContext = baseContext();
  mockPortalSession = jest.fn();
  mockSeatSyncFailedOrgId = null;
});

const renderSetting = () => renderSettingPage(<SubscriptionSetting />, { preloadedState: userSlice(makeUser("admin")) });

describe("SubscriptionSetting content", () => {
  it(
    "shows a loading note and no products until the customer is known",
    () => {
      mockContext = baseContext({ customer: undefined });

      renderSetting();

      expect(screen.getByText(trans("automator.subscription.loading"))).toBeInTheDocument();
      expect(screen.queryByText("Support & SLA")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the customer number and, to an administrator, the organization products with their names",
    () => {
      renderSetting();

      expect(screen.getByText(/Your customer number: 12345/)).toBeInTheDocument();
      expect(screen.getByText(new RegExp(trans("automator.subscription.adminNote")))).toBeInTheDocument();
      expect(screen.getByText("Support & SLA")).toBeInTheDocument();
      expect(screen.getByText("AI Robot")).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "hides the organization products and the admin note from a member",
    () => {
      mockContext = baseContext({ admin: "member" });

      renderSetting();

      expect(screen.getByText(/Your customer number: 12345/)).toBeInTheDocument();
      expect(screen.queryByText(new RegExp(trans("automator.subscription.adminNote")))).toBeNull();
      expect(screen.queryByText("Support & SLA")).toBeNull();
      expect(screen.queryByText("AI Robot")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "never lists the instance license product, which has its own purchase dialog, and shows products of other types to a member",
    () => {
      const instances = { ...InitSubscriptionProducts[0], product: "lowcoder_enterprise_instances", type: "user" };
      const personal = { ...InitSubscriptionProducts[0], product: "personal", type: "user" };
      mockContext = baseContext({
        admin: "member",
        products: [instances, personal],
        subscriptionProducts: [
          { id: "prod_lowcoder_enterprise_instances", name: "Instance licenses", description: "", images: [] },
          { id: "prod_personal", name: "Personal plan", description: "", images: [] },
        ],
      });

      renderSetting();

      expect(screen.queryByText("Instance licenses")).toBeNull();
      expect(screen.getByText("Personal plan")).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it.each([
    ["customerDataError", "automator.subscription.customerError"],
    ["subscriptionDataError", "automator.subscription.subscriptionError"],
    ["checkoutLinkDataError", "automator.subscription.checkoutError"],
  ])(
    "names the problem when the context reports %s",
    (flag, key) => {
      mockContext = baseContext({ [flag]: flag === "subscriptionDataError" ? "boom" : true });

      renderSetting();

      expect(screen.getByRole("heading", { name: trans(key) })).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "tells the user the customer account is being checked",
    () => {
      mockContext = baseContext({ customer: undefined, isCreatingCustomer: true });

      renderSetting();

      expect(screen.getByText(trans("automator.subscription.checkingCustomer"))).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it.each([
    ["the workspace the sync failed for", ORG_ID, true],
    ["another workspace", OTHER_ORG_ID, false],
    ["no workspace", null, false],
  ])(
    "warns about a pending billing seat sync only for %s",
    (_name, failedOrgId, warned) => {
      mockSeatSyncFailedOrgId = failedOrgId;

      renderSetting();

      expect(screen.queryByText(trans("automator.subscription.seatSyncPending")) !== null).toBe(warned);
    },
    SETTING_TIMEOUT_MS
  );
});

describe("SubscriptionSetting customer portal", () => {
  const manage = () => screen.getByRole("button", { name: trans("subscription.manageSubscription") });

  it(
    "opens the customer portal of the customer in a new tab without an opener",
    async () => {
      mockPortalSession.mockResolvedValue({ url: PORTAL_URL });
      const open = spyWindowOpen();
      const user = setupUser();
      renderSetting();

      await user.click(manage());

      await waitFor(() => expect(open).toHaveBeenCalledWith(PORTAL_URL, "_blank", "noopener,noreferrer"));
      expect(mockPortalSession).toHaveBeenCalledWith(CUSTOMER.id);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "says so when the customer has no id and asks the portal for nothing",
    async () => {
      mockContext = baseContext({ customer: { id: "" } });
      const user = setupUser();
      renderSetting();

      await user.click(manage());

      expect(await screen.findByText(trans("automator.subscription.customerUnavailable"))).toBeInTheDocument();
      expect(mockPortalSession).not.toHaveBeenCalled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "says so when the portal answers without a link",
    async () => {
      mockPortalSession.mockResolvedValue({});
      const open = spyWindowOpen();
      const user = setupUser();
      renderSetting();

      await user.click(manage());

      expect(await screen.findByText(trans("automator.subscription.portalLinkError"))).toBeInTheDocument();
      expect(open).not.toHaveBeenCalled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "says so, and logs, when the portal request fails",
    async () => {
      const log = silenceConsole("error");
      mockPortalSession.mockRejectedValue(new Error("stripe down"));
      const open = spyWindowOpen();
      const user = setupUser();
      renderSetting();

      await user.click(manage());

      expect(await screen.findByText(trans("automator.subscription.portalRedirectError"))).toBeInTheDocument();
      expect(log).toHaveBeenCalledWith("Error redirecting to customer portal:", expect.any(Error));
      expect(open).not.toHaveBeenCalled();
    },
    SETTING_TIMEOUT_MS
  );
});
