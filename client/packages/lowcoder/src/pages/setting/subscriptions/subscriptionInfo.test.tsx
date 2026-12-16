import { act, screen } from "@testing-library/react";
import { trans } from "i18n";
import { SUBSCRIPTION_SETTING } from "constants/routesURL";
import { SubscriptionProductsEnum } from "constants/subscriptionConstants";
import { UI_LANGUAGE_KEY } from "util/uiLanguageStorage";
import { restoreLocalStorageItem } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { renderSettingPage, SETTING_TIMEOUT_MS, silenceConsole, spyHistoryPush } from "test/settingAdmin/settingAdmin.test.helpers";
import { SubscriptionInfo } from "./subscriptionInfo";

// The subscription context and the product request are fed by Stripe flows through a private axios instance
// (api/subscriptionApi, tested on its own): the page is tested against what they give it.
let mockContext: Record<string, unknown>;
let mockGetProduct: jest.Mock;
jest.mock("@lowcoder-ee/util/context/SubscriptionContext", () => ({
  useSubscriptionContext: () => mockContext,
}));
jest.mock("@lowcoder-ee/api/subscriptionApi", () => ({
  getProduct: (...args: unknown[]) => mockGetProduct(...args),
}));

const PLAIN_ID = "plain-product";
const PLAIN_PRODUCT = {
  id: `prod_${PLAIN_ID}`,
  name: "Plain product",
  description: "A plain description",
  type: "service",
  images: ["https://cdn.example.com/plain.png"],
  marketing_features: [{ name: "Feature one" }, { name: "Feature two" }],
};
const CHECKOUT_LINK = "https://checkout.stripe.com/pay/cs_9";
const SUPPORT = SubscriptionProductsEnum.SUPPORT;
const AI = SubscriptionProductsEnum.AIROBOT;

const offering = (product: string, overrides: Record<string, unknown> = {}) => ({
  product,
  activeSubscription: false,
  subscriptionId: "",
  checkoutLink: CHECKOUT_LINK,
  ...overrides,
});

beforeEach(() => {
  restoreLocalStorageItem(UI_LANGUAGE_KEY);
  localStorage.removeItem(UI_LANGUAGE_KEY);
  mockContext = { subscriptionProducts: [PLAIN_PRODUCT], products: [], admin: "admin", subscriptionDataError: undefined };
  mockGetProduct = jest.fn().mockResolvedValue(PLAIN_PRODUCT);
});

const renderInfo = (productId: string) =>
  renderSettingPage(<SubscriptionInfo />, { route: `/setting/subscription/info/${productId}`, path: "/setting/subscription/info/:productId" });

describe("SubscriptionInfo for an ordinary product", () => {
  it(
    "shows the product from the context with its image, type, features and a documentation card",
    async () => {
      renderInfo(PLAIN_ID);

      expect(await screen.findAllByText("Plain product")).not.toHaveLength(0);
      expect(screen.getByText("A plain description")).toBeInTheDocument();
      expect(screen.getByRole("img", { name: "Plain product" })).toHaveAttribute("src", PLAIN_PRODUCT.images[0]);
      expect(screen.getByText("SERVICE")).toBeInTheDocument();
      expect(screen.getByText("Feature one")).toBeInTheDocument();
      expect(screen.getByText("Feature two")).toBeInTheDocument();
      expect(screen.getByText(trans("automator.subscription.documentation"))).toBeInTheDocument();
      expect(mockGetProduct).not.toHaveBeenCalled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "fetches a product the context does not hold, after a loading note",
    async () => {
      mockContext = { ...mockContext, subscriptionProducts: [] };

      renderInfo(PLAIN_ID);

      expect(screen.getByText(trans("automator.subscription.loading"))).toBeInTheDocument();
      expect(await screen.findByText("A plain description")).toBeInTheDocument();
      expect(mockGetProduct).toHaveBeenCalledWith(PLAIN_ID);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the load error with a way back when the product cannot be fetched",
    async () => {
      mockContext = { ...mockContext, subscriptionProducts: [] };
      mockGetProduct.mockRejectedValue(new Error("stripe down"));
      const push = spyHistoryPush();
      const user = setupUser();

      renderInfo(PLAIN_ID);

      expect(await screen.findByText(trans("automator.subscription.productLoadError"))).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: trans("subscription.backToSubscriptions") }));
      expect(push).toHaveBeenCalledWith(SUBSCRIPTION_SETTING);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "says the product is unavailable when the fetch answers with nothing",
    async () => {
      mockContext = { ...mockContext, subscriptionProducts: [] };
      mockGetProduct.mockResolvedValue(null);

      renderInfo(PLAIN_ID);

      expect(await screen.findByText(trans("automator.subscription.unavailable"))).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "goes back to the subscriptions from the breadcrumb and draws no image for a product without one",
    async () => {
      mockContext = { ...mockContext, subscriptionProducts: [{ ...PLAIN_PRODUCT, images: [] }] };
      const push = spyHistoryPush();
      const user = setupUser();

      renderInfo(PLAIN_ID);
      await user.click(await screen.findByText(trans("settings.subscription")));

      expect(push).toHaveBeenCalledWith(SUBSCRIPTION_SETTING);
      expect(screen.queryByRole("img", { name: "Plain product" })).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );
});

describe("SubscriptionInfo when the page is left before the product arrives", () => {
  it.each([
    ["answers", () => Promise.resolve(PLAIN_PRODUCT)],
    ["fails", () => Promise.reject(new Error("late failure"))],
  ])(
    "ignores the answer that %s afterwards",
    async (_name, settle) => {
      const log = silenceConsole("error");
      mockContext = { ...mockContext, subscriptionProducts: [] };
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      mockGetProduct.mockImplementation(() => gate.then(settle));
      const { unmount } = renderInfo(PLAIN_ID);

      unmount();
      await act(async () => {
        release();
        await gate;
      });

      expect(mockGetProduct).toHaveBeenCalledTimes(1);
      expect(log).not.toHaveBeenCalled();
    },
    SETTING_TIMEOUT_MS
  );
});

describe("SubscriptionInfo for the story products", () => {
  it(
    "shows the support story, its documentation in the stored language and a start link for an administrator",
    async () => {
      localStorage.setItem(UI_LANGUAGE_KEY, "en");
      mockContext = { ...mockContext, products: [offering(SUPPORT)], subscriptionProducts: [] };
      mockGetProduct.mockRejectedValue(new Error("not needed"));

      renderInfo(SUPPORT);

      const start = await screen.findByRole("link", { name: trans("automator.subscription.startSupport") });
      expect(start).toHaveAttribute("href", CHECKOUT_LINK);
      expect(start).toHaveAttribute("rel", "noopener noreferrer");
      expect(screen.getByText(trans("automator.subscription.included"))).toBeInTheDocument();
      expect(await screen.findByText(/Expert help, without leaving Lowcoder/)).toBeInTheDocument();
      // the product could not be loaded, a story page does not depend on it
      expect(screen.queryByText(trans("automator.subscription.productLoadError"))).toBeNull();
      expect(screen.getByText("Lowcoder Support & SLA")).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "falls back to the English documentation for a language without one",
    async () => {
      localStorage.setItem(UI_LANGUAGE_KEY, "xx");
      mockContext = { ...mockContext, products: [offering(SUPPORT)], subscriptionProducts: [] };

      renderInfo(SUPPORT);

      expect(await screen.findByText(/Expert help, without leaving Lowcoder/)).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the AI robot story with its pricing documentation",
    async () => {
      mockContext = { ...mockContext, products: [offering(AI)], subscriptionProducts: [] };
      mockGetProduct.mockRejectedValue(new Error("not needed"));

      renderInfo(AI);

      expect(await screen.findByRole("link", { name: trans("automator.subscription.startAI") })).toHaveAttribute("href", CHECKOUT_LINK);
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(trans("automator.subscription.title"));
      // without a product record the header names the story product itself
      expect(screen.getByText("AI Robot", { selector: "span" })).toBeInTheDocument();
      expect(screen.getByText(/€3\.49/)).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "offers managing an active subscription instead of starting one",
    async () => {
      mockContext = { ...mockContext, products: [offering(SUPPORT, { activeSubscription: true, subscriptionId: "sub_5" })], subscriptionProducts: [] };
      const push = spyHistoryPush();
      const user = setupUser();

      renderInfo(SUPPORT);
      await user.click(await screen.findByRole("button", { name: trans("subscription.manageSubscription") }));

      expect(push).toHaveBeenCalledWith(`/setting/subscription/details/sub_5/${SUPPORT}`);
      expect(screen.queryByRole("link", { name: trans("automator.subscription.startSupport") })).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "asks a member to have the administrator activate the product",
    async () => {
      mockContext = { ...mockContext, admin: "member", products: [offering(AI)], subscriptionProducts: [] };

      renderInfo(AI);

      expect(await screen.findByText(trans("automator.subscription.askAdmin", { product: "AI Robot" }))).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: trans("automator.subscription.startAI") })).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "names the support product when it asks a member to have the administrator activate it",
    async () => {
      mockContext = { ...mockContext, admin: "member", products: [offering(SUPPORT)], subscriptionProducts: [] };

      renderInfo(SUPPORT);

      expect(await screen.findByText(trans("automator.subscription.askAdmin", { product: "Lowcoder Support" }))).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "disables the start link and says checkout is pending while the administrator has no checkout link",
    async () => {
      mockContext = { ...mockContext, products: [offering(SUPPORT, { checkoutLink: "" })], subscriptionProducts: [] };

      renderInfo(SUPPORT);

      expect(await screen.findByRole("button", { name: trans("automator.subscription.startSupport") })).toBeDisabled();
      expect(screen.getByText(new RegExp(trans("automator.subscription.checkoutPending")))).toBeInTheDocument();
      expect(screen.getByRole("link", { name: trans("automator.subscription.checkSettings") })).toHaveAttribute("href", SUBSCRIPTION_SETTING);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "disables the start link while the subscription data has an error",
    async () => {
      mockContext = { ...mockContext, subscriptionDataError: "boom", products: [offering(AI)], subscriptionProducts: [] };

      renderInfo(AI);

      // a disabled antd link loses its href and its role: it cannot be followed
      const start = (await screen.findByText(trans("automator.subscription.startAI"))).closest("a")!;
      expect(start).toHaveClass("ant-btn-disabled");
      expect(start).not.toHaveAttribute("href");
    },
    SETTING_TIMEOUT_MS
  );
});
