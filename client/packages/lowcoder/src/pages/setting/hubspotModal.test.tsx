import { act, render, screen, waitFor } from "@testing-library/react";
import { HubspotModal } from "./hubspotModal";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";
import { removeHubspotScriptAfterTest } from "test/environments/environments.test.helpers";
import { SETTING_TIMEOUT_MS } from "test/settingAdmin/settingAdmin.test.helpers";

const SCRIPT_ID = "hubspot-script";
const SCRIPT_SRC = "https://js-eu1.hsforms.net/forms/embed/v2.js";
const FORM_TARGET = "#hubspot-form";
const FORM_OPTIONS = {
  region: "eu1",
  portalId: "144574215",
  formId: "f03697ad-62cf-4161-a3de-228a2db1180b",
  target: FORM_TARGET,
};
const ORG_ID = "org-1";
const HBSPT_DESCRIPTOR = Object.getOwnPropertyDescriptor(window, "hbspt");
const LOCATION_DESCRIPTOR = Object.getOwnPropertyDescriptor(window, "location");

let create: jest.Mock;
const installHubspot = () => {
  create = jest.fn();
  Object.defineProperty(window, "hbspt", { configurable: true, value: { forms: { create } } });
};
const setHostname = (hostname: string) =>
  Object.defineProperty(window, "location", { configurable: true, value: { hostname, origin: `https://${hostname}` } });

beforeEach(() => {
  removeHubspotScriptAfterTest();
  restoreProperty(window, "hbspt", HBSPT_DESCRIPTOR);
  restoreProperty(window, "location", LOCATION_DESCRIPTOR);
  Object.defineProperty(window, "hbspt", { configurable: true, value: undefined });
  setHostname("lowcoder.example");
});

const useFakeTimersForTest = () => {
  jest.useFakeTimers();
  registerRestorer(() => jest.useRealTimers());
};

const renderModal = (props: { open?: boolean; deploymentIds?: string[] } = {}) =>
  render(<HubspotModal open={props.open ?? true} onClose={jest.fn()} orgId={ORG_ID} deploymentIds={props.deploymentIds ?? []} />);

describe("HubspotModal script loading", () => {
  it(
    "loads nothing while the dialog is closed",
    () => {
      renderModal({ open: false });

      expect(document.getElementById(SCRIPT_ID)).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "appends the HubSpot embed script once when the dialog opens, and builds the form when the script has loaded",
    async () => {
      renderModal();

      const script = document.getElementById(SCRIPT_ID) as HTMLScriptElement;
      expect(script).not.toBeNull();
      expect(script.src).toBe(SCRIPT_SRC);
      expect(script.async).toBe(true);
      expect(script.defer).toBe(true);
      expect(document.querySelectorAll(`#${SCRIPT_ID}`)).toHaveLength(1);
      expect(window.hbspt).toBeUndefined();

      installHubspot();
      script.dispatchEvent(new Event("load"));

      await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
      expect(create).toHaveBeenCalledWith(FORM_OPTIONS);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "does not build a form when the loaded script left no HubSpot global behind",
    async () => {
      useFakeTimersForTest();
      renderModal();
      const script = document.getElementById(SCRIPT_ID) as HTMLScriptElement;
      installHubspot();
      Object.defineProperty(window, "hbspt", { configurable: true, value: undefined });

      script.dispatchEvent(new Event("load"));
      // the form is created from a zero-delay timer: run it before concluding nothing happened
      act(() => {
        jest.runOnlyPendingTimers();
      });

      expect(create).not.toHaveBeenCalled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "builds the form at once when the script is already on the page and HubSpot is ready",
    async () => {
      const existing = document.createElement("script");
      existing.id = SCRIPT_ID;
      document.body.appendChild(existing);
      installHubspot();

      renderModal();

      await waitFor(() => expect(create).toHaveBeenCalledWith(FORM_OPTIONS));
      expect(document.querySelectorAll(`#${SCRIPT_ID}`)).toHaveLength(1);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "waits for the existing script's load event when HubSpot is not ready yet",
    async () => {
      useFakeTimersForTest();
      const existing = document.createElement("script");
      existing.id = SCRIPT_ID;
      document.body.appendChild(existing);

      renderModal();
      // nothing may be queued while HubSpot is missing: run every pending timer, then provide HubSpot afterwards
      act(() => {
        jest.runOnlyPendingTimers();
      });
      installHubspot();
      act(() => {
        jest.runOnlyPendingTimers();
      });
      expect(create).not.toHaveBeenCalled();

      existing.dispatchEvent(new Event("load"));
      act(() => {
        jest.runOnlyPendingTimers();
      });

      expect(create).toHaveBeenCalledTimes(1);
      expect(create).toHaveBeenCalledWith(FORM_OPTIONS);
    },
    SETTING_TIMEOUT_MS
  );
});

describe("HubspotModal content", () => {
  it(
    "shows the organization id and lists every deployment id on a self-hosted installation",
    () => {
      renderModal({ deploymentIds: ["dep-a", "dep-b"] });

      expect(screen.getByText(ORG_ID)).toBeInTheDocument();
      expect(screen.getByText("Deployment IDs:")).toBeInTheDocument();
      expect(screen.getByText("dep-a")).toBeInTheDocument();
      expect(screen.getByText("dep-b")).toBeInTheDocument();
      expect(screen.queryByText("No deployments found.")).toBeNull();
      expect(document.querySelector(FORM_TARGET)).not.toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "says so when there is no deployment id",
    () => {
      renderModal({ deploymentIds: [] });

      expect(screen.getByText("No deployments found.")).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "leaves the deployment ids out on the Lowcoder cloud domain",
    () => {
      setHostname("app.lowcoder.cloud");

      renderModal({ deploymentIds: ["dep-a"] });

      expect(screen.getByText(ORG_ID)).toBeInTheDocument();
      expect(screen.queryByText("Deployment IDs:")).toBeNull();
      expect(screen.queryByText("dep-a")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );
});
