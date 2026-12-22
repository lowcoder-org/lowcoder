import { screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { trans } from "i18n";
import { InitSubscriptionProducts } from "constants/subscriptionConstants";
import { restoreProperty } from "test/teardown.test.helpers";
import { makeUser, renderSettingPage, SETTING_TIMEOUT_MS, userSlice } from "test/settingAdmin/settingAdmin.test.helpers";
import { Subscription } from "./index";

// The context provider talks to Stripe through a private axios instance (tested on its own); the routes are tested with
// a provider that hands out a fixed value.
let mockContext: Record<string, unknown>;
jest.mock("@lowcoder-ee/util/context/SubscriptionContext", () => ({
  SubscriptionContextProvider: ({ children }: { children: unknown }) => children,
  useSubscriptionContext: () => mockContext,
}));
jest.mock("@lowcoder-ee/api/subscriptionApi", () => ({
  getProduct: () => Promise.resolve({ id: "prod_x", name: "Routed product", description: "d", type: "service", images: [], marketing_features: [] }),
  getSubscriptionDetails: () => Promise.resolve([{ status: "active" }, { data: [] }]),
  getInvoices: () => Promise.resolve([]),
  getCustomerPortalSession: () => Promise.resolve({}),
}));
jest.mock("api/subscriptionApi", () => ({
  getProduct: () => Promise.resolve({ id: "prod_x", name: "Routed product" }),
  getSubscriptionDetails: () => Promise.resolve([{ status: "active" }, { data: [] }]),
  getInvoices: () => Promise.resolve([]),
}));
jest.mock("util/workspaceSeatSync", () => ({ useSeatSyncFailure: () => null }));

const LOCATION_DESCRIPTOR = Object.getOwnPropertyDescriptor(window, "location");

beforeEach(() => {
  mockContext = {
    admin: "admin",
    customer: { id: "cus_1" },
    products: InitSubscriptionProducts,
    subscriptionProducts: [{ id: "prod_x", name: "Routed product", description: "d", type: "service", images: [], marketing_features: [] }],
  };
});

function renderRoutes(pathname: string) {
  return renderSettingPage(
    <MemoryRouter initialEntries={[pathname]}>
      <Subscription />
    </MemoryRouter>,
    { preloadedState: userSlice(makeUser("admin")) }
  );
}

describe("Subscription routes", () => {
  it(
    "shows the subscription overview at the settings path",
    () => {
      renderRoutes("/setting/subscription");

      expect(screen.getByText(/Your customer number: 1/)).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows a product's information at the info path",
    async () => {
      renderRoutes("/setting/subscription/info/x");

      expect(await screen.findAllByText("Routed product")).not.toHaveLength(0);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the subscription details at the details path",
    async () => {
      renderRoutes("/setting/subscription/details/sub_1/x");

      expect(await screen.findByText(trans("subscription.subscriptionDetails"), { selector: ".ant-card-head-title" })).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the thank-you page at the success path",
    () => {
      renderRoutes("/setting/subscription/success");

      expect(screen.getByText(trans("subscription.successTitle"))).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the cancellation page at the cancel path",
    () => {
      restoreProperty(window, "location", LOCATION_DESCRIPTOR);
      Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, replace: jest.fn() } });

      renderRoutes("/setting/subscription/cancel");

      expect(screen.getByText(trans("automator.subscription.canceled"))).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the error page at the error path",
    () => {
      renderRoutes("/setting/subscription/error");

      expect(screen.getByText(`${trans("settings.subscription")} | ${trans("error")}`)).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows nothing at a path that is not a subscription route",
    () => {
      const { container } = renderRoutes("/setting/subscription/unknown/path");

      expect(container.querySelector("h1, h3, table")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );
});
