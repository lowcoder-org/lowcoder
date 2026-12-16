import { screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { axiosError, failure, rejection, stubAxios } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { SECRET_MARKER, timeoutAxiosError } from "api/datasourceFailureFixtures";
import {
  COMPONENT_TEST_TIMEOUT_MS,
  componentTest,
  ENVIRONMENT_API_KEY,
  ENVIRONMENT_API_URL,
  makeEnvironment,
  removeHubspotScriptAfterTest,
  renderEnvironmentsPage,
  silenceConsole,
} from "test/environments/environments.test.helpers";
import ContactLowcoderModal from "./ContactLowcoderModal";

const DEPLOYMENT_ID_URL = `${ENVIRONMENT_API_URL}/api/configs/deploymentId`;
const DEPLOYMENT_ID = "deployment-123";
const label = (key: string) => trans(key);

const renderModal = (props: Partial<React.ComponentProps<typeof ContactLowcoderModal>> = {}) => {
  removeHubspotScriptAfterTest();
  const onClose = jest.fn();
  const view = renderEnvironmentsPage(<ContactLowcoderModal visible environment={makeEnvironment()} onClose={onClose} {...props} />);
  return { ...view, onClose };
};

describe("ContactLowcoderModal", () => {
  componentTest("renders nothing and requests nothing while not visible", () => {
    const http = stubAxios({});
    renderModal({ visible: false });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(http.calls()).toEqual([]);
  });

  componentTest("while the deployment id is loading it shows the progress text and the loading placeholder", async () => {
    let release: (value: string) => void = () => undefined;
    const gate = new Promise<string>((resolve) => {
      release = resolve;
    });
    stubAxios({ get: { [DEPLOYMENT_ID_URL]: () => gate } });

    renderModal();

    expect(await screen.findByText(label("environments.contactLowcoder_fetchingDeploymentInfo"))).toBeInTheDocument();
    expect(screen.getByText(new RegExp(label("environments.contactLowcoder_loading")))).toBeInTheDocument();
    release(DEPLOYMENT_ID);
    // the form modal takes over once the id is known
    expect(await screen.findByText(label("enterprise.requestLicense"))).toBeInTheDocument();
  });

  componentTest("with a deployment id it asks for it with the environment key and shows the license request form for it", async () => {
    const http = stubAxios({ get: { [DEPLOYMENT_ID_URL]: DEPLOYMENT_ID } });
    renderModal();

    expect(await screen.findByText(label("enterprise.requestLicense"))).toBeInTheDocument();

    expect(http.callsTo("get", DEPLOYMENT_ID_URL)[0].config?.headers).toMatchObject({ Authorization: `Bearer ${ENVIRONMENT_API_KEY}` });
    expect(screen.getByText(DEPLOYMENT_ID)).toBeInTheDocument();
  });

  componentTest("closing the form modal closes the whole dialog", async () => {
    const user = setupUser();
    stubAxios({ get: { [DEPLOYMENT_ID_URL]: DEPLOYMENT_ID } });
    const { onClose } = renderModal();
    const title = await screen.findByText(label("enterprise.requestLicense"));

    await user.click(within(title.closest(".ant-modal") as HTMLElement).getByRole("button", { name: "Close" }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  describe("without a usable configuration", () => {
    test.each([
      ["API service URL", { environmentApiServiceUrl: "" }],
      ["API key", { environmentApikey: "" }],
    ])("a missing %s is reported and nothing is requested", async (_name, override) => {
      const http = stubAxios({});
      renderModal({ environment: makeEnvironment(override) });

      expect(await screen.findByText(label("environments.contactLowcoder_apiConfigurationError"))).toBeInTheDocument();
      expect(screen.getByText(label("environments.contactLowcoder_unableToLoadContactForm"))).toBeInTheDocument();
      expect(http.calls()).toEqual([]);
    }, COMPONENT_TEST_TIMEOUT_MS);
  });

  describe("when the deployment id cannot be loaded", () => {
    componentTest("an Error shows its message with the environment context and 'not available' as deployment id", async () => {
      stubAxios({ get: { [DEPLOYMENT_ID_URL]: failure(axiosError(500)) } });
      silenceConsole("error");
      renderModal({ environment: makeEnvironment({ environmentName: "Staging", environmentId: "env-9" }) });

      expect(await screen.findByText("Request failed with status code 500")).toBeInTheDocument();
      expect(screen.getByText(new RegExp(`Staging`))).toBeInTheDocument();
      expect(screen.getByText(new RegExp("env-9"))).toBeInTheDocument();
      expect(screen.getByText(new RegExp(label("environments.contactLowcoder_notAvailable")))).toBeInTheDocument();
    });

    componentTest("an unnamed environment shows the placeholder name", async () => {
      stubAxios({ get: { [DEPLOYMENT_ID_URL]: rejection(new Error("x")) } });
      silenceConsole("error");
      renderModal({ environment: makeEnvironment({ environmentName: undefined }) });

      expect(await screen.findByText(new RegExp(label("environments.contactLowcoder_unnamedEnvironment")))).toBeInTheDocument();
    });

    componentTest("a rejection that is not an Error shows the translated fallback", async () => {
      stubAxios({ get: { [DEPLOYMENT_ID_URL]: rejection("x") } });
      silenceConsole("error");
      renderModal();

      expect(await screen.findByText(label("environments.contactLowcoder_failedToFetchDeploymentId"))).toBeInTheDocument();
    });

    componentTest("the failure is logged without the Bearer key or the request body", async () => {
      stubAxios({ get: { [DEPLOYMENT_ID_URL]: rejection(timeoutAxiosError()) } });
      const log = silenceConsole("error");
      renderModal();

      await waitFor(() => expect(log).toHaveBeenCalledWith("Failed to fetch deployment ID:", expect.anything()));

      expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET_MARKER);
    });

    componentTest("closing the dialog resets it and calls onClose", async () => {
      const user = setupUser();
      stubAxios({ get: { [DEPLOYMENT_ID_URL]: rejection(new Error("down")) } });
      silenceConsole("error");
      const { onClose } = renderModal();
      await screen.findByText("down");

      await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));

      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});
