import { act, render, waitFor } from "@testing-library/react";
import { triggerModuleEventAction } from "lowcoder-core";
import { createRef } from "react";
import { AppViewInstance } from "appView/AppViewInstance";
import { LowcoderAppView } from "appView/LowcoderAppView";
import { axiosError, failure, stubApi, stubAxios } from "test/httpBoundary.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import {
  APP_DSL,
  APP_ID,
  EVENT_NAME,
  INPUT_COMP_VALUE,
  INPUT_GIVEN,
  INPUT_NAME,
  MODULE_DSL,
  OUTPUT_NAME,
  prepareAppRendering,
  preserveSdkState,
  SDK_BASE_URL,
  SDK_WEB_URL,
  VIEW_URL,
} from "test/appShell/appView.test.helpers";
import { appShellTest } from "test/appShell/appShell.test.helpers";

// the app view renders inside the production store; the singleton of the test store keeps sagas away
jest.mock("redux/store/store", () => require("test/pageHarness.test.helpers").createSingletonStoreModule());

const BASE_OPTIONS = { baseUrl: SDK_BASE_URL, webUrl: SDK_WEB_URL, moduleDslMap: {} };
const MOUNT_ERROR = "Lowcoder app could not mount";

beforeEach(() => {
  prepareAppRendering();
  stubAxios();
  stubApi();
  preserveSdkState();
});

const spyDestroy = () => {
  const destroy = jest.spyOn(AppViewInstance.prototype, "destroy");
  registerRestorer(() => destroy.mockRestore());
  return destroy;
};

describe("LowcoderAppView", () => {
  appShellTest("mounts the application into its own element and hands the instance to the ref", async () => {
    const ref = createRef<AppViewInstance | undefined>();

    const { container, findByDisplayValue } = render(
      <LowcoderAppView ref={ref} appId={APP_ID} className="sdk-host" appDsl={APP_DSL} {...BASE_OPTIONS} />
    );

    expect(container.querySelector(".sdk-host")).not.toBeNull();
    expect(await findByDisplayValue(INPUT_COMP_VALUE)).toBeInTheDocument();
    await waitFor(() => expect(ref.current).toBeInstanceOf(AppViewInstance));
  });

  appShellTest("passes module outputs to the handler, and applies the module inputs it is given", async () => {
    const onOutput = jest.fn();
    const view = (inputs?: Record<string, string>) => (
      <LowcoderAppView
        appId={APP_ID}
        appDsl={MODULE_DSL}
        moduleInputs={inputs}
        onModuleOutputChange={onOutput}
        {...BASE_OPTIONS}
      />
    );
    const { rerender } = render(view());
    await waitFor(() => expect(onOutput).toHaveBeenCalled());

    rerender(view({ [INPUT_NAME]: INPUT_GIVEN }));

    await waitFor(() => expect(onOutput).toHaveBeenLastCalledWith({ [OUTPUT_NAME]: INPUT_GIVEN }));
  });

  appShellTest("sends module events to the handler of the moment, not to an old one", async () => {
    const ref = createRef<AppViewInstance | undefined>();
    const first = jest.fn();
    const second = jest.fn();
    const view = (handler: (name: string) => void) => (
      <LowcoderAppView ref={ref} appId={APP_ID} appDsl={MODULE_DSL} onModuleEventTriggered={handler} {...BASE_OPTIONS} />
    );
    const { rerender } = render(view(first));
    await waitFor(() => expect(ref.current).toBeDefined());
    await waitFor(() => expect(ref.current!["comp"]).not.toBeNull());

    rerender(view(second));
    await waitFor(() => expect(ref.current!["events"].get("moduleEventTriggered")).toBe(second));
    act(() => {
      ref.current!["comp"]!.dispatch(triggerModuleEventAction(EVENT_NAME));
    });

    expect(second).toHaveBeenCalledWith(EVENT_NAME);
    expect(first).not.toHaveBeenCalled();
  });

  appShellTest("removes its handlers from the instance when it unmounts", async () => {
    const ref = createRef<AppViewInstance | undefined>();
    const { unmount } = render(
      <LowcoderAppView ref={ref} appId={APP_ID} appDsl={MODULE_DSL} onModuleEventTriggered={jest.fn()} {...BASE_OPTIONS} />
    );
    await waitFor(() => expect(ref.current).toBeDefined());
    const instance = ref.current!;
    expect(instance["events"].size).toBe(1);

    unmount();

    expect(instance["events"].size).toBe(0);
  });

  appShellTest("destroys the instance after it unmounts, and removes its mount node at once", async () => {
    const ref = createRef<AppViewInstance | undefined>();
    const destroy = spyDestroy();
    const { container, unmount } = render(<LowcoderAppView ref={ref} appId={APP_ID} appDsl={APP_DSL} {...BASE_OPTIONS} />);
    await waitFor(() => expect(ref.current).toBeDefined());
    const mountNode = container.firstElementChild!.firstElementChild!;
    expect(mountNode.isConnected).toBe(true);

    unmount();

    expect(mountNode.isConnected).toBe(false);
    await waitFor(() => expect(destroy).toHaveBeenCalledTimes(1));
  });

  appShellTest("destroys an instance that finishes loading after the view was unmounted", async () => {
    const destroy = spyDestroy();
    const { unmount } = render(<LowcoderAppView appId={APP_ID} appDsl={APP_DSL} {...BASE_OPTIONS} />);

    // unmounted while bootstrapAppAt has not resolved: the load of the instance module and its first render are still pending
    unmount();

    await waitFor(() => expect(destroy).toHaveBeenCalledTimes(1));
  });

  appShellTest("mounts a new instance when the application id changes, and destroys the old one", async () => {
    const OTHER_ID = "app-other";
    const ref = createRef<AppViewInstance | undefined>();
    const destroy = spyDestroy();
    const view = (appId: string) => <LowcoderAppView ref={ref} appId={appId} appDsl={APP_DSL} {...BASE_OPTIONS} />;
    const { rerender, container } = render(view(APP_ID));
    await waitFor(() => expect(ref.current).toBeDefined());
    const first = ref.current;

    rerender(view(OTHER_ID));

    await waitFor(() => expect(ref.current).toBeDefined());
    await waitFor(() => expect(ref.current).not.toBe(first));
    await waitFor(() => expect(destroy).toHaveBeenCalledTimes(1));
    expect(first!["appId" as keyof AppViewInstance]).toBe(APP_ID);
    expect(ref.current!["appId" as keyof AppViewInstance]).toBe(OTHER_ID);
    // one live mount node: the old one was removed from the host
    expect(container.firstElementChild!.childElementCount).toBe(1);
  });

  appShellTest("logs a failure to mount instead of throwing", async () => {
    stubAxios({ get: { [VIEW_URL(APP_ID)]: failure(axiosError(500)) } });
    const logged = jest.spyOn(console, "error").mockImplementation(() => undefined);
    registerRestorer(() => logged.mockRestore());

    render(<LowcoderAppView appId={APP_ID} {...BASE_OPTIONS} />);

    await waitFor(() => expect(logged.mock.calls.some(([message]) => message === MOUNT_ERROR)).toBe(true));
    await act(async () => undefined);
  });
});
