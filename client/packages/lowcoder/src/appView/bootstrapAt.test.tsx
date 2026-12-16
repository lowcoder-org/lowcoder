import { act, screen } from "@testing-library/react";
import { AppViewInstance } from "appView/AppViewInstance";
import { bootstrapAppAt } from "appView/bootstrapAt";
import { axiosError, failure, stubApi, stubAxios } from "test/httpBoundary.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { APP_DSL, APP_ID, INPUT_COMP_VALUE, prepareAppRendering, preserveSdkState, SDK_BASE_URL, SDK_WEB_URL, VIEW_URL } from "test/appShell/appView.test.helpers";
import { appShellTest, removeAfterTest } from "test/appShell/appShell.test.helpers";

// the app view renders inside the production store; the singleton of the test store keeps sagas away
jest.mock("redux/store/store", () => require("test/pageHarness.test.helpers").createSingletonStoreModule());

const NO_ELEMENT_MESSAGE = "bootstrapAppAt requires an existing DOM element.";
const OPTIONS = { baseUrl: SDK_BASE_URL, webUrl: SDK_WEB_URL, appDsl: APP_DSL, moduleDslMap: {} };

beforeEach(() => {
  prepareAppRendering();
  preserveSdkState();
});

function mountNode() {
  const node = document.createElement("div");
  document.body.appendChild(node);
  removeAfterTest(node);
  return node;
}

describe("bootstrapAppAt", () => {
  appShellTest("refuses a missing element", async () => {
    await expect(bootstrapAppAt(APP_ID, null)).rejects.toThrow(NO_ELEMENT_MESSAGE);
  });

  appShellTest("mounts the application into the element and returns the ready instance", async () => {
    stubAxios();
    stubApi();
    const node = mountNode();
    let instance!: AppViewInstance;

    await act(async () => {
      instance = await bootstrapAppAt(APP_ID, node, OPTIONS);
    });

    expect(instance).toBeInstanceOf(AppViewInstance);
    expect(await screen.findByDisplayValue(INPUT_COMP_VALUE)).toBeInTheDocument();
    act(() => instance.destroy());
  });

  appShellTest("destroys the instance and passes the error on when loading fails", async () => {
    stubAxios({ get: { [VIEW_URL(APP_ID)]: failure(axiosError(500)) } });
    const destroy = jest.spyOn(AppViewInstance.prototype, "destroy");
    registerRestorer(() => destroy.mockRestore());
    const node = mountNode();

    await act(async () => {
      await expect(bootstrapAppAt(APP_ID, node, { baseUrl: SDK_BASE_URL, webUrl: SDK_WEB_URL })).rejects.toMatchObject({
        response: { status: 500 },
      });
    });

    expect(destroy).toHaveBeenCalledTimes(1);
  });
});
