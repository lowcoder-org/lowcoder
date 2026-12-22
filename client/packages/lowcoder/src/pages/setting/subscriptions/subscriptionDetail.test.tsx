import { screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { SUBSCRIPTION_SETTING } from "constants/routesURL";
import { setupUser } from "test/user.test.helpers";
import { renderSettingPage, SETTING_TIMEOUT_MS, silenceConsole, spyHistoryPush } from "test/settingAdmin/settingAdmin.test.helpers";
import { SubscriptionDetail } from "./subscriptionDetail";

// The subscription flows run through a private axios instance (api/subscriptionApi, tested on its own): the page is tested
// against the answers of those functions, and the context against the products it holds.
let mockContext: Record<string, unknown>;
let mockGetProduct: jest.Mock;
let mockGetSubscriptionDetails: jest.Mock;
let mockGetInvoices: jest.Mock;
jest.mock("@lowcoder-ee/util/context/SubscriptionContext", () => ({
  useSubscriptionContext: () => mockContext,
}));
jest.mock("api/subscriptionApi", () => ({
  getProduct: (...args: unknown[]) => mockGetProduct(...args),
  getSubscriptionDetails: (...args: unknown[]) => mockGetSubscriptionDetails(...args),
  getInvoices: (...args: unknown[]) => mockGetInvoices(...args),
}));

const PRODUCT_ID = "prod-abc";
const SUBSCRIPTION_ID = "sub_77";
const ROUTE = `/setting/subscription/details/${SUBSCRIPTION_ID}/${PRODUCT_ID}`;
const ROUTE_PATH = "/setting/subscription/details/:subscriptionId/:productId";
const START = 1700000000; // 2023-11-14
const PERIOD_END = 1702592000; // 2023-12-14
const PRODUCT = { id: `prod_${PRODUCT_ID}`, name: "Support & SLA" };
const SUBSCRIPTION = [{ status: "active", start_date: START, current_period_end: PERIOD_END }, { data: [] }];

const invoice = (overrides: Record<string, unknown> = {}) => ({
  id: "in_1",
  number: "INV-0001",
  customer_name: "Acme GmbH",
  customer_email: "billing@acme.example",
  billing_reason: "subscription_cycle",
  status: "paid",
  hosted_invoice_url: "https://invoice.stripe.com/i/1",
  invoice_pdf: "https://invoice.stripe.com/i/1/pdf",
  currency: "eur",
  lines: {
    data: [
      { id: "il_1", description: "Seats x 3", amount: 4500, period: { start: START, end: PERIOD_END } },
      { id: "il_2", description: "Free credit", amount: 0, period: { start: START, end: PERIOD_END } },
    ],
  },
  ...overrides,
});

beforeEach(() => {
  mockContext = { subscriptionProducts: [PRODUCT] };
  mockGetProduct = jest.fn().mockResolvedValue({ id: PRODUCT.id, name: "Fetched product" });
  mockGetSubscriptionDetails = jest.fn().mockResolvedValue(SUBSCRIPTION);
  mockGetInvoices = jest.fn().mockResolvedValue([invoice()]);
});

const renderDetail = () => renderSettingPage(<SubscriptionDetail />, { route: ROUTE, path: ROUTE_PATH });
/** The value cell next to a label of the subscription card (the first description list on the page). */
const valueOf = (label: string) => screen.getAllByText(label, { selector: "th > span" })[0].closest("th")!.nextElementSibling as HTMLElement;

describe("SubscriptionDetail loading", () => {
  it(
    "shows a skeleton until the data has arrived",
    async () => {
      const { container } = renderDetail();

      expect(container.querySelector(".ant-skeleton")).not.toBeNull();
      expect(await screen.findByText(trans("subscription.subscriptionDetails"), { selector: ".ant-card-head-title" })).toBeInTheDocument();
      expect(container.querySelector(".ant-skeleton")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "uses the product the context already holds and asks only for the subscription and its invoices",
    async () => {
      renderDetail();

      await screen.findByText("Support & SLA");
      expect(mockGetProduct).not.toHaveBeenCalled();
      expect(mockGetSubscriptionDetails).toHaveBeenCalledWith(SUBSCRIPTION_ID);
      expect(mockGetInvoices).toHaveBeenCalledWith(SUBSCRIPTION_ID);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "fetches the product when the context does not hold it",
    async () => {
      mockContext = { subscriptionProducts: [] };

      renderDetail();

      expect(await screen.findByText("Fetched product")).toBeInTheDocument();
      expect(mockGetProduct).toHaveBeenCalledWith(PRODUCT_ID);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "logs and shows the page with placeholders when loading fails",
    async () => {
      const log = silenceConsole("error");
      mockGetSubscriptionDetails.mockRejectedValue(new Error("stripe down"));

      renderDetail();

      await waitFor(() => expect(log).toHaveBeenCalledWith("Error loading subscription details:", expect.any(Error)));
      await screen.findByText(trans("subscription.subscriptionDetails"), { selector: ".ant-card-head-title" });
      expect(valueOf(trans("subscription.status"))).toHaveTextContent(trans("automator.subscription.unavailableValue"));
      expect(screen.getByText(trans("subscription.noInvoices"))).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "goes back to the subscriptions from the breadcrumb",
    async () => {
      const push = spyHistoryPush();
      const user = setupUser();
      renderDetail();

      await user.click(await screen.findByText(trans("settings.subscription")));

      expect(push).toHaveBeenCalledWith(SUBSCRIPTION_SETTING);
    },
    SETTING_TIMEOUT_MS
  );
});

describe("SubscriptionDetail subscription card", () => {
  it(
    "shows the product, the status in colour and the start and end of the current period",
    async () => {
      renderDetail();
      await screen.findByText("Support & SLA");

      expect(valueOf(trans("subscription.status"))).toHaveTextContent(trans("automator.subscription.statuses.active"));
      expect(valueOf(trans("subscription.status"))).toHaveStyle({ color: "green" });
      expect(valueOf(trans("subscription.startDate")).textContent).toMatch(/^1[01]\/\d{1,2}\/2023$/);
      expect(valueOf(trans("subscription.currentPeriodEnd")).textContent).toMatch(/^12\/\d{1,2}\/2023$/);
    },
    SETTING_TIMEOUT_MS
  );

  it.each([
    ["canceled", "automator.subscription.statuses.canceled"],
    ["past_due", "automator.subscription.statuses.past_due"],
    ["something_new", null],
  ])(
    "marks the %s status red and names it, an unknown status as the server sent it",
    async (status, key) => {
      mockGetSubscriptionDetails.mockResolvedValue([{ status, start_date: START, current_period_end: PERIOD_END }, { data: [] }]);

      renderDetail();
      await screen.findByText("Support & SLA");

      expect(valueOf(trans("subscription.status"))).toHaveTextContent(key ? trans(key) : status);
      expect(valueOf(trans("subscription.status"))).toHaveStyle({ color: "red" });
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the unavailable placeholder for a product without a name and treats a missing usage list as empty",
    async () => {
      mockContext = { subscriptionProducts: [] };
      mockGetProduct.mockResolvedValue({ id: PRODUCT.id });
      mockGetSubscriptionDetails.mockResolvedValue([SUBSCRIPTION[0]]);

      renderDetail();

      await screen.findByText(trans("subscription.subscriptionDetails"), { selector: ".ant-card-head-title" });
      expect(valueOf(trans("subscription.productName"))).toHaveTextContent(trans("automator.subscription.unavailableValue"));
      expect(screen.getByText(trans("subscription.noUsageRecords"))).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  // COV-DEF-410: a missing start or end date is shown as the text "Invalid Date": `new Date(undefined * 1000)
  // .toLocaleDateString()` is a non-empty string, so the `|| unavailableValue` placeholder next to it never applies.
  describe("a subscription without dates", () => {
    beforeEach(async () => {
      mockGetSubscriptionDetails.mockResolvedValue([{ status: "active" }, { data: [] }]);
      renderDetail();
      await screen.findByText("Support & SLA");
    }, SETTING_TIMEOUT_MS);

    it("still shows its status (precondition, holds before and after a fix)", () => {
      expect(valueOf(trans("subscription.status"))).toHaveTextContent(trans("automator.subscription.statuses.active"));
    });

    it.failing("COV-DEF-410 shows the unavailable placeholder for the start and end of the period", () => {
      expect(valueOf(trans("subscription.startDate"))).toHaveTextContent(trans("automator.subscription.unavailableValue"));
      expect(valueOf(trans("subscription.currentPeriodEnd"))).toHaveTextContent(trans("automator.subscription.unavailableValue"));
    });
  });
});

describe("SubscriptionDetail invoices and usage", () => {
  it(
    "shows an invoice with its customer, reason, status and links",
    async () => {
      renderDetail();
      const card = (await screen.findByText(`${trans("subscription.invoiceNumber")} - INV-0001`)).closest(".ant-card") as HTMLElement;

      expect(within(card).getByText("Acme GmbH")).toBeInTheDocument();
      expect(within(card).getByText(trans("subscription.subscriptionCycle"))).toBeInTheDocument();
      expect(within(card).getByText(trans("automator.subscription.statuses.paid"))).toHaveStyle({ color: "green" });
      expect(within(card).getByRole("link", { name: trans("subscription.viewInvoice") })).toHaveAttribute("href", "https://invoice.stripe.com/i/1");
      expect(within(card).getByRole("link", { name: trans("subscription.downloadPDF") })).toHaveAttribute("href", "https://invoice.stripe.com/i/1/pdf");
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "lists the chargeable line items with money and periods, and leaves out lines of zero amount",
    async () => {
      renderDetail();
      const card = (await screen.findByText(`${trans("subscription.invoiceNumber")} - INV-0001`)).closest(".ant-card") as HTMLElement;

      const rows = within(card.querySelector(".ant-table") as HTMLElement).getAllByRole("row").slice(1);
      expect(rows).toHaveLength(1);
      expect(within(rows[0]).getByText("Seats x 3")).toBeInTheDocument();
      expect(within(rows[0]).getByText("45.00 EUR")).toBeInTheDocument();
      expect(within(rows[0]).getByText(/^11\/\d{1,2}\/2023$/)).toBeInTheDocument();
      expect(within(rows[0]).getByText(/^12\/\d{1,2}\/2023$/)).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "falls back to the customer's email, shows an unknown reason as unavailable and an unpaid invoice in red",
    async () => {
      mockGetInvoices.mockResolvedValue([invoice({ customer_name: "", billing_reason: "manual", status: "open" })]);

      renderDetail();
      const card = (await screen.findByText(`${trans("subscription.invoiceNumber")} - INV-0001`)).closest(".ant-card") as HTMLElement;

      expect(within(card).getByText("billing@acme.example")).toBeInTheDocument();
      expect(within(card).getByText(trans("automator.subscription.unavailableValue"))).toBeInTheDocument();
      expect(within(card).getByText(trans("automator.subscription.statuses.open"))).toHaveStyle({ color: "red" });
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "says there are no invoices, and no usage records, when the lists are empty",
    async () => {
      mockGetInvoices.mockResolvedValue([]);

      renderDetail();

      expect(await screen.findByText(trans("subscription.noInvoices"))).toBeInTheDocument();
      expect(screen.getByText(trans("subscription.noUsageRecords"))).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "lists the usage records of the period with their units, a record without usage in grey",
    async () => {
      mockGetSubscriptionDetails.mockResolvedValue([
        SUBSCRIPTION[0],
        { data: [{ total_usage: 12, period: { start: START } }, { total_usage: 0, period: { start: PERIOD_END } }] },
      ]);

      renderDetail();

      const used = await screen.findByText(/Usage for 12 units/, { selector: ".ant-timeline-item-content" });
      expect(used.closest(".ant-timeline-item")?.querySelector(".ant-timeline-item-head")).toHaveClass("ant-timeline-item-head-green");
      const unused = screen.getByText(/Usage for 0 units/, { selector: ".ant-timeline-item-content" });
      expect(unused.closest(".ant-timeline-item")?.querySelector(".ant-timeline-item-head")).toHaveClass("ant-timeline-item-head-gray");
      expect(screen.queryByText(trans("subscription.noUsageRecords"))).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );
});
