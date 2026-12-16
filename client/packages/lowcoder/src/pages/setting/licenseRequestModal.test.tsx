import { useState } from "react";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import {
  ADMIN_NAME,
  makeUser,
  ORG_ID,
  renderSettingPage,
  SETTING_FLOW_TIMEOUT_MS,
  SETTING_TIMEOUT_MS,
  userSlice,
} from "test/settingAdmin/settingAdmin.test.helpers";
import { Answer, rejection, stubApi } from "test/httpBoundary.test.helpers";
import { restoreProperty } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { LicenseRequestModal } from "./licenseRequestModal";

const CHECKOUT_API_URL = "/enterprise-licenses/checkout";
const SELF_HOSTED_ORIGIN = "https://lowcoder.example";
const CHECKOUT_PAGE_URL = "https://checkout.stripe.com/c/pay/cs_9";
const DEPLOYMENT_ID = "dep-0001";
const SECOND_DEPLOYMENT_ID = "dep-0002";
const ORG_NAME = "Org One";
const PAYMENT_FAILED_TEXT = "Could not open payment. Please retry; your request will not be duplicated.";
const LOCATION_DESCRIPTOR = Object.getOwnPropertyDescriptor(window, "location");

const CONTACT = {
  address: "1 Main Street, Berlin",
  registerNumber: "HRB 12345",
  contactPhone: "+49 30 123456",
};

let assign: jest.Mock;
let onClose: jest.Mock;
beforeEach(() => {
  assign = jest.fn();
  onClose = jest.fn();
  restoreProperty(window, "location", LOCATION_DESCRIPTOR);
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { hostname: "lowcoder.example", origin: SELF_HOSTED_ORIGIN, assign },
  });
});

function renderModal(options: { role?: "admin" | "member"; deploymentId?: string; open?: boolean } = {}) {
  const preloaded = userSlice(makeUser(options.role ?? "admin"), {
    ui: {
      config: { deploymentId: options.deploymentId ?? DEPLOYMENT_ID },
      application: { homeOrg: { id: ORG_ID, name: ORG_NAME } },
    },
  } as any);
  const page = renderSettingPage(<ModalHost initiallyOpen={options.open ?? true} />, { preloadedState: preloaded });
  return page;
}

const TOGGLE_LABEL = "toggle dialog";
/** Holds the `open` flag so a test can close and reopen the dialog inside the same store provider. */
function ModalHost({ initiallyOpen }: { initiallyOpen: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <>
      <button type="button" aria-label={TOGGLE_LABEL} onClick={() => setOpen((value) => !value)} />
      <LicenseRequestModal open={open} onClose={onClose} orgId={ORG_ID} />
    </>
  );
}

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;

async function fillCompany(user: ReturnType<typeof setupUser>) {
  await user.type(field("Billing address"), CONTACT.address);
  await user.type(field("Company registration number"), CONTACT.registerNumber);
  await user.type(field("Contact phone"), CONTACT.contactPhone);
}

async function toInstancesStep(user: ReturnType<typeof setupUser>) {
  await fillCompany(user);
  await user.click(screen.getByRole("button", { name: "Continue" }));
  await screen.findByText("Number of instances");
}

describe("LicenseRequestModal company step", () => {
  it(
    "refuses a user who is not a workspace admin and shows no form",
    async () => {
      renderModal({ role: "member" });

      expect(await screen.findByText("Only a workspace admin can purchase Enterprise licenses.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
      expect(screen.queryByLabelText("Company name")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "pre-fills company, contact name and e-mail from the organization and the signed-in user",
    async () => {
      renderModal();

      await waitFor(() => expect(field("Company name").value).toBe(ORG_NAME));
      expect(field("Contact person").value).toBe(ADMIN_NAME);
      expect(field("Contact email").value).toBe("alice@example.com");
      expect(field("Billing address").value).toBe("");
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "does not advance while required fields are empty, and shows what is missing",
    async () => {
      const user = setupUser();
      renderModal();
      await waitFor(() => expect(field("Company name").value).toBe(ORG_NAME));

      await user.click(screen.getByRole("button", { name: "Continue" }));

      expect(await screen.findByText("Enter billing address.")).toBeInTheDocument();
      expect(screen.getByText("Enter company registration number.")).toBeInTheDocument();
      expect(screen.getByText("Enter contact phone.")).toBeInTheDocument();
      // optional fields are not required
      expect(screen.queryByText(/Enter tax id/i)).toBeNull();
      expect(screen.queryByText("Number of instances")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "rejects a malformed contact e-mail",
    async () => {
      const user = setupUser();
      renderModal();
      await waitFor(() => expect(field("Company name").value).toBe(ORG_NAME));
      await fillCompany(user);
      await user.clear(field("Contact email"));
      await user.type(field("Contact email"), "not-an-email");

      await user.click(screen.getByRole("button", { name: "Continue" }));

      expect(await screen.findByText("Enter a valid email address.")).toBeInTheDocument();
      expect(screen.queryByText("Number of instances")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "falls back to the user name when the profile has no name, and starts empty when the organization is unknown",
    async () => {
      renderSettingPage(<LicenseRequestModal open onClose={onClose} orgId={ORG_ID} />, {
        preloadedState: userSlice(makeUser("admin"), { ui: { config: { deploymentId: "" } } } as any),
      });

      await waitFor(() => expect(field("Contact person").value).not.toBe(""));
      expect(field("Company name").value).toBe("");
    },
    SETTING_TIMEOUT_MS
  );
});

describe("LicenseRequestModal instances and billing", () => {
  it(
    "totals one annual instance by default and reveals the monthly price when switched",
    async () => {
      const user = setupUser();
      renderModal();
      await waitFor(() => expect(field("Company name").value).toBe(ORG_NAME));
      await toInstancesStep(user);

      expect(screen.getByText("Total: $4,990 / year")).toBeInTheDocument();
      expect((field("Instance 1 · This installation") as HTMLInputElement).value).toBe(DEPLOYMENT_ID);
      expect(field("Instance 1 · This installation")).toHaveAttribute("readonly");

      await user.click(screen.getByRole("radio", { name: /Monthly/ }));

      expect(await screen.findByText("Total: $459 / month")).toBeInTheDocument();
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "adds a deployment id input per instance and multiplies the total",
    async () => {
      const user = setupUser();
      renderModal();
      await waitFor(() => expect(field("Company name").value).toBe(ORG_NAME));
      await toInstancesStep(user);

      await user.click(screen.getByRole("combobox"));
      await user.click(await screen.findByText("3 instances"));

      expect(await screen.findByText("Total: $14,970 / year")).toBeInTheDocument();
      expect(screen.getByLabelText("Instance 2 · Other installation")).toBeInTheDocument();
      expect(screen.getByLabelText("Instance 3 · Other installation")).toBeInTheDocument();
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "requires another instance's deployment id to match the id pattern",
    async () => {
      const user = setupUser();
      renderModal();
      await waitFor(() => expect(field("Company name").value).toBe(ORG_NAME));
      await toInstancesStep(user);
      await user.click(screen.getByRole("combobox"));
      await user.click(await screen.findByText("2 instances"));
      await user.type(await screen.findByLabelText("Instance 2 · Other installation"), "bad id!");

      await user.click(screen.getByRole("button", { name: "Continue" }));

      expect(await screen.findByText("Use the deployment ID shown in that installation.")).toBeInTheDocument();
      expect(screen.queryByText("Review & pay", { selector: ".ant-steps-item-active *" })).toBeNull();
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "requires every instance to have a different deployment id",
    async () => {
      const user = setupUser();
      renderModal();
      await waitFor(() => expect(field("Company name").value).toBe(ORG_NAME));
      await toInstancesStep(user);
      await user.click(screen.getByRole("combobox"));
      await user.click(await screen.findByText("2 instances"));
      await user.type(await screen.findByLabelText("Instance 2 · Other installation"), DEPLOYMENT_ID);

      await user.click(screen.getByRole("button", { name: "Continue" }));

      expect(await screen.findByText("Each instance needs a different deployment ID.")).toBeInTheDocument();
      expect(screen.queryByText("Continue to Secure Payment")).toBeNull();
    },
    SETTING_FLOW_TIMEOUT_MS
  );
});

describe("LicenseRequestModal review and payment", () => {
  async function toReview(user: ReturnType<typeof setupUser>, second = SECOND_DEPLOYMENT_ID) {
    await waitFor(() => expect(field("Company name").value).toBe(ORG_NAME));
    await toInstancesStep(user);
    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByText("2 instances"));
    await user.type(await screen.findByLabelText("Instance 2 · Other installation"), second);
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByRole("button", { name: "Continue to Secure Payment" });
  }

  const checkoutRoute = (answer: Answer) => stubApi({ post: { [CHECKOUT_API_URL]: answer } });

  it(
    "summarises company, instances and price, and goes back to the previous step",
    async () => {
      const user = setupUser();
      renderModal();
      await toReview(user);

      expect(screen.getByText(ORG_NAME, { selector: ".ant-card-head-title" })).toBeInTheDocument();
      expect(screen.getByText(CONTACT.address)).toBeInTheDocument();
      expect(screen.getByText(`Registration: ${CONTACT.registerNumber} · Phone: ${CONTACT.contactPhone}`)).toBeInTheDocument();
      expect(screen.getByText("2 instances · $9,980 / year")).toBeInTheDocument();
      expect(screen.getByText(DEPLOYMENT_ID)).toBeInTheDocument();
      expect(screen.getByText(SECOND_DEPLOYMENT_ID)).toBeInTheDocument();
      expect(screen.queryByText(/Tax ID:/)).toBeNull();

      await user.click(screen.getByRole("button", { name: "Back" }));

      expect(await screen.findByText("Number of instances")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Continue to Secure Payment" })).toBeNull();
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "shows the tax and VAT ids and the singular monthly price when they are given",
    async () => {
      const user = setupUser();
      renderModal();
      await waitFor(() => expect(field("Company name").value).toBe(ORG_NAME));
      await user.type(field("Tax ID (optional)"), "TAX-1");
      await user.type(field("VAT ID (optional)"), "VAT-1");
      await toInstancesStep(user);
      await user.click(screen.getByRole("radio", { name: /Monthly/ }));
      await user.click(screen.getByRole("button", { name: "Continue" }));

      expect(await screen.findByText("Tax ID: TAX-1")).toBeInTheDocument();
      expect(screen.getByText("VAT ID: VAT-1")).toBeInTheDocument();
      expect(screen.getByText("1 instance · $459 / month")).toBeInTheDocument();
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "creates the checkout and sends the browser to the Stripe page it returns",
    async () => {
      const user = setupUser();
      const api = checkoutRoute({ data: { success: true, requestId: "srv", checkoutUrl: CHECKOUT_PAGE_URL } });
      renderModal();
      await toReview(user);

      await user.click(screen.getByRole("button", { name: "Continue to Secure Payment" }));

      await waitFor(() => expect(assign).toHaveBeenCalledWith(CHECKOUT_PAGE_URL));
      const [call] = api.callsTo("post", CHECKOUT_API_URL);
      expect(call.body).toMatchObject({
        orgId: ORG_ID,
        billingInterval: "year",
        deploymentIds: [DEPLOYMENT_ID, SECOND_DEPLOYMENT_ID],
        contactData: { companyName: ORG_NAME, ...CONTACT },
        returnOrigin: SELF_HOSTED_ORIGIN,
      });
      expect((call.body as { requestId: string }).requestId).toMatch(/^[0-9a-f-]{36}$/);
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "reports a failed checkout and retries it under the same request id so a payment is never duplicated",
    async () => {
      const user = setupUser();
      let attempts = 0;
      const api = checkoutRoute(() => {
        attempts += 1;
        if (attempts === 1) throw Object.assign(new Error("boom"), { response: { status: 500 } });
        return { data: { success: true, checkoutUrl: CHECKOUT_PAGE_URL } };
      });
      renderModal();
      await toReview(user);

      await user.click(screen.getByRole("button", { name: "Continue to Secure Payment" }));
      expect(await screen.findByText(PAYMENT_FAILED_TEXT)).toBeInTheDocument();
      expect(assign).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: "Continue to Secure Payment" }));

      await waitFor(() => expect(assign).toHaveBeenCalledWith(CHECKOUT_PAGE_URL));
      const [first, second] = api.callsTo("post", CHECKOUT_API_URL).map((call) => (call.body as { requestId: string }).requestId);
      expect(first).toEqual(expect.any(String));
      expect(first).toBe(second);
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "uses a new request id once the order has been changed after a failed attempt",
    async () => {
      const user = setupUser();
      const api = checkoutRoute(rejection(Object.assign(new Error("boom"), { response: { status: 500 } })));
      renderModal();
      await toReview(user);
      await user.click(screen.getByRole("button", { name: "Continue to Secure Payment" }));
      expect(await screen.findByText(PAYMENT_FAILED_TEXT)).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Back" }));
      await user.click(screen.getByRole("radio", { name: /Monthly/ }));
      await user.click(screen.getByRole("button", { name: "Continue" }));
      await user.click(await screen.findByRole("button", { name: "Continue to Secure Payment" }));

      await waitFor(() => expect(api.callsTo("post", CHECKOUT_API_URL)).toHaveLength(2));
      const [first, second] = api.callsTo("post", CHECKOUT_API_URL).map((call) => (call.body as { requestId: string }).requestId);
      expect(first).toEqual(expect.any(String));
      expect(second).toEqual(expect.any(String));
      expect(first).not.toBe(second);
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "starts over from the first step when the dialog is closed and opened again",
    async () => {
      const user = setupUser();
      renderModal();
      await toReview(user);

      fireEvent.click(screen.getByLabelText(TOGGLE_LABEL));
      await waitFor(() => expect(screen.queryByRole("button", { name: "Continue to Secure Payment" })).toBeNull());
      fireEvent.click(screen.getByLabelText(TOGGLE_LABEL));

      expect(await screen.findByLabelText("Company name")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Continue to Secure Payment" })).toBeNull();
    },
    SETTING_FLOW_TIMEOUT_MS
  );
});

describe("LicenseRequestModal on the public cloud", () => {
  it(
    "shows the self-hosting guidance instead of the purchase form",
    async () => {
      Object.defineProperty(window, "location", {
        configurable: true,
        value: { hostname: "app.lowcoder.cloud", origin: "https://app.lowcoder.cloud", assign },
      });

      renderModal();

      expect(await screen.findByRole("dialog")).toHaveTextContent("Enterprise Edition is self-hosted");
      expect(screen.queryByLabelText("Company name")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );
});
