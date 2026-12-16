import { screen, waitFor } from "@testing-library/react";
import {
  ADMIN_ID,
  makeUser,
  ORG_ID,
  renderSettingPage,
  SETTING_TIMEOUT_MS,
  userSlice,
} from "test/settingAdmin/settingAdmin.test.helpers";
import { Answer, rejection, stubApi } from "test/httpBoundary.test.helpers";
import { restoreProperty } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { useEnterpriseLicenseSync } from "util/enterpriseLicenseSync";
import { EnterpriseLicenses } from "./EnterpriseLicenses";

// file-saver writes through the browser's download machinery, which jsdom does not have. The factory reads the variable lazily.
let mockSaveAs: jest.Mock;
jest.mock("file-saver", () => ({ saveAs: (...args: unknown[]) => mockSaveAs(...args) }));

const STATUS_URL = "/enterprise-licenses/status";
const SYNC_URL = "/enterprise-licenses/sync";
const DOWNLOAD_URL = "/enterprise-licenses/download";
const PORTAL_URL = "/enterprise-licenses/portal";
const SELF_HOSTED_ORIGIN = "https://lowcoder.example";
const DEPLOYMENT_ID = "dep-0001";
const LICENSE_TEXT = "LICENSE-BYTES";
const CHECKOUT_URL = "https://checkout.stripe.com/c/pay/cs_1";
const BILLING_URL = "https://billing.stripe.com/p/session/bps_1";
const NO_PURCHASES_TEXT = "No Enterprise purchases for your admin account yet.";
const LOCATION_DESCRIPTOR = Object.getOwnPropertyDescriptor(window, "location");

const result = (extra: object) => ({ data: { success: true, ...extra } });
const status = (orders: unknown[], licenses: unknown[]) => result({ orders, licenses });
const ORDER_AWAITING = {
  requestId: "r1",
  companyName: "Acme GmbH",
  billingInterval: "year",
  deploymentIds: ["a", "b"],
  status: "awaiting_payment",
  checkoutUrl: CHECKOUT_URL,
};
const ORDER_PAID = { requestId: "r2", companyName: "Beta Ltd", billingInterval: "month", deploymentIds: ["c"], status: "paid" };
const LICENSE = { id: "l1", filename: "acme-2026.lic", deploymentId: "a", notBefore: "2026-01-01", notAfter: "2027-01-01" };
const PURCHASES = status([ORDER_AWAITING, ORDER_PAID], [LICENSE]);

/** Runs the app's real license synchronisation, which fills the shared status store the card reads. */
function SyncHost() {
  useEnterpriseLicenseSync(ORG_ID, ADMIN_ID, true);
  return null;
}

let assign: jest.Mock;
beforeEach(() => {
  mockSaveAs = jest.fn();
  assign = jest.fn();
  restoreProperty(window, "location", LOCATION_DESCRIPTOR);
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { hostname: "lowcoder.example", origin: SELF_HOSTED_ORIGIN, assign },
  });
});

function renderLicenses(options: { role?: "admin" | "member"; deploymentId?: string } = {}) {
  return renderSettingPage(
    <>
      <SyncHost />
      <EnterpriseLicenses />
    </>,
    {
      preloadedState: userSlice(makeUser(options.role ?? "admin"), {
        ui: { config: { deploymentId: options.deploymentId ?? "" } },
      } as any),
    }
  );
}

const stubLicenseApi = (post: Record<string, Answer> = {}) =>
  stubApi({ post: { [STATUS_URL]: PURCHASES, [SYNC_URL]: PURCHASES, ...post } });

describe("EnterpriseLicenses on a self-hosted installation", () => {
  it(
    "renders nothing for somebody who is not an organization administrator",
    async () => {
      stubApi({ post: { [STATUS_URL]: status([], []) } });

      const { container } = renderLicenses({ role: "member" });

      await waitFor(() => expect(container.querySelector(".ant-card")).toBeNull());
      expect(screen.queryByText("Enterprise licenses")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows this installation's deployment id, or a loading note while it is unknown",
    async () => {
      stubApi({ post: { [STATUS_URL]: status([], []) } });
      const { unmount } = renderLicenses({ deploymentId: DEPLOYMENT_ID });
      expect(await screen.findByText(DEPLOYMENT_ID)).toBeInTheDocument();
      expect(screen.queryByText("Loading…")).toBeNull();
      unmount();

      renderLicenses();
      expect(await screen.findByText("Loading…")).toBeInTheDocument();
      expect(screen.queryByText(DEPLOYMENT_ID)).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "tells the user there are no purchases yet once the status has been read, without a synchronisation",
    async () => {
      const api = stubApi({ post: { [STATUS_URL]: status([], []) } });

      renderLicenses();

      expect(await screen.findByText(NO_PURCHASES_TEXT)).toBeInTheDocument();
      expect(api.callsTo("post", STATUS_URL)).toHaveLength(1);
      expect(api.callsTo("post", SYNC_URL)).toHaveLength(0);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "lists the orders and the license files with their validity, and synchronises when purchases exist",
    async () => {
      const api = stubLicenseApi();

      renderLicenses();

      expect(await screen.findByText("Acme GmbH")).toBeInTheDocument();
      expect(screen.getByText("Beta Ltd")).toBeInTheDocument();
      expect(screen.getByText("2 instances · Annual")).toBeInTheDocument();
      expect(screen.getByText("1 instances · Monthly")).toBeInTheDocument();
      expect(screen.getByText("awaiting_payment")).toBeInTheDocument();
      expect(screen.getByText("paid")).toBeInTheDocument();
      expect(screen.getByText("acme-2026.lic")).toBeInTheDocument();
      expect(screen.getByText("2026-01-01 – 2027-01-01")).toBeInTheDocument();
      expect(screen.queryByText(NO_PURCHASES_TEXT)).toBeNull();
      await waitFor(() => expect(api.callsTo("post", SYNC_URL)).toHaveLength(1));
      expect(api.callsTo("post", STATUS_URL)[0].body).toEqual({ orgId: ORG_ID, returnOrigin: SELF_HOSTED_ORIGIN });
      expect(api.callsTo("post", SYNC_URL)[0].body).toEqual({ orgId: ORG_ID, returnOrigin: SELF_HOSTED_ORIGIN });
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "explains why the license status could not be read, instead of the empty-state note",
    async () => {
      stubApi({ post: { [STATUS_URL]: rejection(Object.assign(new Error("down"), { response: { status: 503 } })) } });

      renderLicenses();

      expect(await screen.findByText("License refresh failed")).toBeInTheDocument();
      expect(screen.getByText(/temporarily unavailable/)).toBeInTheDocument();
      expect(screen.queryByText(NO_PURCHASES_TEXT)).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "asks again with the refresh flag when the user presses Refresh licenses",
    async () => {
      const api = stubApi({ post: { [STATUS_URL]: status([], []) } });
      const user = setupUser();
      renderLicenses();
      await screen.findByText(NO_PURCHASES_TEXT);

      await user.click(screen.getByRole("button", { name: "Refresh licenses" }));

      await waitFor(() => expect(api.callsTo("post", STATUS_URL)).toHaveLength(2));
      expect(api.callsTo("post", STATUS_URL)[0].body).toEqual({ orgId: ORG_ID, returnOrigin: SELF_HOSTED_ORIGIN });
      expect(api.callsTo("post", STATUS_URL)[1].body).toEqual({ orgId: ORG_ID, refresh: true, returnOrigin: SELF_HOSTED_ORIGIN });
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "opens the purchase wizard from the Request Enterprise licenses button",
    async () => {
      stubApi({ post: { [STATUS_URL]: status([], []) } });
      const user = setupUser();
      renderLicenses();
      await screen.findByText(NO_PURCHASES_TEXT);

      await user.click(screen.getByRole("button", { name: "Request Enterprise licenses" }));

      expect(await screen.findByRole("dialog")).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );
});

describe("EnterpriseLicenses actions", () => {
  async function renderWithPurchases(post: Record<string, Answer> = {}) {
    const api = stubLicenseApi(post);
    renderLicenses();
    await screen.findByText("acme-2026.lic");
    return api;
  }

  it(
    "continues an unpaid order at its Stripe checkout page and offers billing management only for the other orders",
    async () => {
      const user = setupUser();
      await renderWithPurchases();

      expect(screen.getAllByRole("button", { name: "Continue payment" })).toHaveLength(1);
      expect(screen.getAllByRole("button", { name: "Manage billing" })).toHaveLength(1);
      await user.click(screen.getByRole("button", { name: "Continue payment" }));

      expect(assign).toHaveBeenCalledTimes(1);
      expect(assign).toHaveBeenCalledWith(CHECKOUT_URL);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "opens the billing portal of a paid order, asking for that order",
    async () => {
      const user = setupUser();
      const api = await renderWithPurchases({ [PORTAL_URL]: result({ url: BILLING_URL }) });

      await user.click(screen.getByRole("button", { name: "Manage billing" }));

      await waitFor(() => expect(assign).toHaveBeenCalledWith(BILLING_URL));
      expect(api.callsTo("post", PORTAL_URL)[0].body).toEqual({ orgId: ORG_ID, requestId: "r2", returnOrigin: SELF_HOSTED_ORIGIN });
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "reports that billing management could not be opened when the portal request fails, and does not navigate",
    async () => {
      const user = setupUser();
      await renderWithPurchases({ [PORTAL_URL]: rejection(Object.assign(new Error("boom"), { response: { status: 500 } })) });

      await user.click(screen.getByRole("button", { name: "Manage billing" }));

      expect(await screen.findByText("Could not open billing management.")).toBeInTheDocument();
      expect(assign).not.toHaveBeenCalled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "reports that billing management could not be opened when the portal address is not a Stripe page",
    async () => {
      const user = setupUser();
      await renderWithPurchases({ [PORTAL_URL]: result({ url: "https://evil.example/portal" }) });

      await user.click(screen.getByRole("button", { name: "Manage billing" }));

      expect(await screen.findByText("Could not open billing management.")).toBeInTheDocument();
      expect(assign).not.toHaveBeenCalled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "downloads a license file decoded from base64 under its own file name",
    async () => {
      const user = setupUser();
      const api = await renderWithPurchases({
        [DOWNLOAD_URL]: result({ filename: "acme-2026.lic", license: btoa(LICENSE_TEXT) }),
      });

      await user.click(screen.getByRole("button", { name: "Download .lic" }));

      await waitFor(() => expect(mockSaveAs).toHaveBeenCalledTimes(1));
      const [blob, filename] = mockSaveAs.mock.calls[0];
      expect(filename).toBe("acme-2026.lic");
      expect(blob).toBeInstanceOf(Blob);
      expect(blob.type).toBe("application/octet-stream");
      expect(blob.size).toBe(LICENSE_TEXT.length);
      // the bytes are the decoded text, not just as many bytes
      const bytes = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.readAsText(blob);
      });
      expect(bytes).toBe(LICENSE_TEXT);
      expect(api.callsTo("post", DOWNLOAD_URL)[0].body).toEqual({ orgId: ORG_ID, licenseId: "l1", returnOrigin: SELF_HOSTED_ORIGIN });
      // the busy state ends so the file can be downloaded again
      await waitFor(() => expect(screen.getByRole("button", { name: "Download .lic" })).not.toHaveClass("ant-btn-loading"));
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "reports that the license could not be downloaded when the request fails, and saves nothing",
    async () => {
      const user = setupUser();
      await renderWithPurchases({ [DOWNLOAD_URL]: rejection(Object.assign(new Error("boom"), { response: { status: 500 } })) });

      await user.click(screen.getByRole("button", { name: "Download .lic" }));

      expect(await screen.findByText("Could not download this license. Please refresh and try again.")).toBeInTheDocument();
      expect(mockSaveAs).not.toHaveBeenCalled();
    },
    SETTING_TIMEOUT_MS
  );
});
