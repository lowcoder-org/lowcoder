import { act, render, screen, waitFor } from "@testing-library/react";
import { ReactNode, useState } from "react";
import { Provider } from "react-redux";
import log from "loglevel";
import { valueComp } from "comps/generators";
import { CompAction, CompConstructor } from "lowcoder-core";
import { EditorContext } from "comps/editorState";
import { CompContext } from "comps/utils/compContext";
import { ExternalEditorContext } from "util/context/ExternalEditorContext";
import { createTestStore } from "test/pageHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { RemoteCompInfo } from "types/remoteComp";
import { remoteComp } from "./remoteComp";

const PACKAGE_NAME = "some-plugin";
const LOWCODER_COMPS = "lowcoder-comps";
const PLUGIN_VERSION = "2.0.0";
const COMPS_VERSION_FROM_APP = "1.5.0";
const COMPS_VERSION_FROM_NPM = "1.9.0";
const OWN_APP_ID = "module-app";
const HOST_APP_ID = "host-app";
const LOAD_ERROR = "network is down";
const LOADED_VALUE = 123;

const remoteInfo = (overrides: Partial<RemoteCompInfo> = {}): RemoteCompInfo => ({
  isRemote: true,
  source: "npm",
  packageName: PACKAGE_NAME,
  compName: "Chart",
  ...overrides,
});

type ViewContexts = {
  appSettingsVersion?: string;
  compVersion?: string;
  hostApplicationId?: string;
  npmVersion?: string;
};

/** Draws the view of a remote comp that is not loaded yet, inside the contexts the view reads its package version and app id from. */
function renderRemoteView(comp: any, contexts: ViewContexts = {}, content: () => ReactNode = () => comp.getView()) {
  const { store } = createTestStore({
    preloadedState: contexts.npmVersion ? { npmPlugin: { packageVersion: { [LOWCODER_COMPS]: contexts.npmVersion } } } : {},
  });
  const editor = { getAppSettings: () => ({ lowcoderCompVersion: contexts.appSettingsVersion }) };
  const wrap = (children: ReactNode) => (
    <Provider store={store}>
      <ExternalEditorContext.Provider
        value={{ applicationId: OWN_APP_ID, hostApplicationId: contexts.hostApplicationId } as any}
      >
        <EditorContext.Provider value={editor as any}>
          <CompContext.Provider
            value={{ compType: "remote", comp: contexts.compVersion ? { comp: { version: contexts.compVersion } } : undefined }}
          >
            {children}
          </CompContext.Provider>
        </EditorContext.Provider>
      </ExternalEditorContext.Provider>
    </Provider>
  );
  return render(wrap(content()));
}

/** A remote comp whose loader is a recording stub; `dispatch` records the actions the comp sends. */
function build(
  info: RemoteCompInfo | undefined,
  loader: ((info: any) => Promise<CompConstructor | null>) | undefined,
  loadingElement?: () => ReactNode
) {
  const Remote = remoteComp(info, loader as any, loadingElement);
  const dispatched: CompAction[] = [];
  const comp: any = new Remote({ dispatch: (action: CompAction) => dispatched.push(action) });
  return { Remote, comp, dispatched };
}

const loadedComp = () => Promise.resolve(valueComp(LOADED_VALUE));

describe("RemoteComp view", () => {
  it("shows the loading skeleton while the component is being loaded", async () => {
    const loader = jest.fn(() => new Promise<CompConstructor | null>(() => {}));
    const { comp } = build(remoteInfo(), loader);

    const view = renderRemoteView(comp);

    expect(view.container.querySelector(".ant-skeleton")).toBeInTheDocument();
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it("shows the loading element of the comp instead of the skeleton when it has one", async () => {
    const { comp } = build(remoteInfo(), () => new Promise(() => {}), () => <span>custom loading</span>);

    const view = renderRemoteView(comp);

    expect(screen.getByText("custom loading")).toBeInTheDocument();
    expect(view.container.querySelector(".ant-skeleton")).toBeNull();
  });

  it("is replaced on screen by the loaded component, which keeps the value the saved app held", async () => {
    const LOADED_VALUE_TEXT = "loaded with";
    class LoadedComp extends (valueComp<number>(0) as CompConstructor) {
      override getView() {
        return <span>{`${LOADED_VALUE_TEXT} ${this.toJsonValue()}`}</span>;
      }
    }
    const Remote = remoteComp(remoteInfo(), () => Promise.resolve(LoadedComp as any));
    let current: any;
    let redraw: (comp: any) => void = () => {};
    const dispatch = (action: CompAction) => {
      current = current.reduce(action);
      redraw(current);
    };
    current = new Remote({ dispatch, value: 456 });
    function Screen() {
      const [comp, setComp] = useState(current);
      redraw = setComp;
      return <>{comp.getView()}</>;
    }

    const view = renderRemoteView(current, {}, () => <Screen />);
    expect(view.container.querySelector(".ant-skeleton")).toBeInTheDocument();

    expect(await screen.findByText(`${LOADED_VALUE_TEXT} 456`)).toBeInTheDocument();
    expect(view.container.querySelector(".ant-skeleton")).toBeNull();
  });

  it("gives the loader the package version and the app id the view is drawn for", async () => {
    const loader = jest.fn(loadedComp);
    const { comp } = build(remoteInfo(), loader);

    renderRemoteView(comp, { hostApplicationId: HOST_APP_ID });

    await waitFor(() => expect(loader).toHaveBeenCalledTimes(1));
    expect(loader).toHaveBeenCalledWith({ ...remoteInfo(), packageVersion: "latest", appId: HOST_APP_ID });
  });

  it("uses the own app id when the comp is not drawn inside a host app", async () => {
    const loader = jest.fn(loadedComp);
    const { comp } = build(remoteInfo(), loader);

    renderRemoteView(comp);

    await waitFor(() => expect(loader).toHaveBeenCalledTimes(1));
    expect((loader.mock.calls[0] as any[])[0].appId).toBe(OWN_APP_ID);
  });
});

describe("RemoteComp view when the component cannot be loaded", () => {
  let loader: jest.Mock;
  let view: ReturnType<typeof render>;
  beforeEach(async () => {
    loader = jest.fn(() => Promise.reject(new Error(LOAD_ERROR)));
    view = renderRemoteView(build(remoteInfo(), loader).comp);
    // the one load has been asked for, and it has failed, before any of the tests below looks at the screen
    await waitFor(() => expect(loader).toHaveBeenCalledTimes(1));
    await act(async () => {
      await Promise.resolve();
    });
  });

  it("asked the loader once, and the view is still on screen", () => {
    expect(loader).toHaveBeenCalledTimes(1);
    expect(view.container.firstChild).not.toBeNull();
  });

  // COV-DEF-307: RemoteComp.load swallows the loader failure, so the view never shows the reason (plans/coverage-defects.md)
  it.failing("COV-DEF-307 shows the reason instead of the loading skeleton", async () => {
    expect(await screen.findByText(`Error: ${LOAD_ERROR}`)).toBeInTheDocument();
    expect(view.container.querySelector(".ant-skeleton")).toBeNull();
  });
});

describe("RemoteComp package version", () => {
  const lowcoderComps = () => remoteInfo({ packageName: LOWCODER_COMPS });

  async function versionRequestedBy(info: RemoteCompInfo, contexts: ViewContexts) {
    const loader = jest.fn(loadedComp);
    const { comp } = build(info, loader);
    renderRemoteView(comp, contexts);
    await waitFor(() => expect(loader).toHaveBeenCalledTimes(1));
    return (loader.mock.calls[0] as any[])[0].packageVersion;
  }

  it("is the version the app settings pin for the lowcoder comps", async () => {
    expect(await versionRequestedBy(lowcoderComps(), { appSettingsVersion: COMPS_VERSION_FROM_APP, npmVersion: COMPS_VERSION_FROM_NPM })).toBe(
      COMPS_VERSION_FROM_APP
    );
  });

  it("is the newest version the registry reported when the app settings say latest", async () => {
    expect(await versionRequestedBy(lowcoderComps(), { appSettingsVersion: "latest", npmVersion: COMPS_VERSION_FROM_NPM })).toBe(
      COMPS_VERSION_FROM_NPM
    );
  });

  it("is latest when the app settings say latest and the registry has not reported", async () => {
    expect(await versionRequestedBy(lowcoderComps(), { appSettingsVersion: "latest" })).toBe("latest");
  });

  it("is latest when the app settings say nothing", async () => {
    expect(await versionRequestedBy(lowcoderComps(), { npmVersion: COMPS_VERSION_FROM_NPM })).toBe(COMPS_VERSION_FROM_NPM);
  });

  it("is the version stored on the comp for a plugin that is not the lowcoder comps", async () => {
    expect(await versionRequestedBy(remoteInfo(), { compVersion: PLUGIN_VERSION, appSettingsVersion: COMPS_VERSION_FROM_APP })).toBe(
      PLUGIN_VERSION
    );
  });

  it("is the version stored on the comp for the lowcoder comps from the bundle, whatever the app settings say", async () => {
    expect(
      await versionRequestedBy(remoteInfo({ packageName: LOWCODER_COMPS, source: "bundle" }), {
        compVersion: PLUGIN_VERSION,
        appSettingsVersion: COMPS_VERSION_FROM_APP,
      })
    ).toBe(PLUGIN_VERSION);
  });

  it("is latest for a plugin whose comp has no stored version", async () => {
    expect(await versionRequestedBy(remoteInfo(), { appSettingsVersion: COMPS_VERSION_FROM_APP })).toBe("latest");
  });
});

describe("RemoteComp loading", () => {
  const nothingLoaded = () => Promise.resolve(null);

  function silenceLog() {
    const error = jest.spyOn(log, "error").mockImplementation(() => {});
    registerRestorer(() => error.mockRestore());
    return error;
  }

  it("does nothing without remote info", async () => {
    const loader = jest.fn(loadedComp);
    const { comp, dispatched } = build(undefined, loader);

    await comp.load();

    expect(loader).not.toHaveBeenCalled();
    expect(dispatched).toHaveLength(0);
  });

  it("logs the info and loads nothing when no loader exists for the source", async () => {
    const error = silenceLog();
    const info = remoteInfo({ source: "unknown" as any });
    const { comp, dispatched } = build(info, undefined);

    await comp.load();

    expect(error).toHaveBeenCalledWith("loader not found, remote info:", info);
    expect(dispatched).toHaveLength(0);
  });

  it("does not replace itself when the loader returns no component", async () => {
    const { comp, dispatched } = build(remoteInfo(), nothingLoaded);

    await comp.load();

    expect(dispatched).toHaveLength(0);
  });

  it("shares one load between callers that ask while it is running, and loads again afterwards", async () => {
    let finish!: (value: CompConstructor | null) => void;
    const loader = jest.fn(() => new Promise<CompConstructor | null>((resolve) => (finish = resolve)));
    const { comp } = build(remoteInfo(), loader);

    const first = comp.load();
    const second = comp.load();
    await act(async () => {
      finish(null);
      await Promise.all([first, second]);
    });
    expect(loader).toHaveBeenCalledTimes(1);

    const third = comp.load();
    await act(async () => {
      finish(null);
      await third;
    });
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("passes the saved value to the loaded component and announces it to the parent", async () => {
    const Remote = remoteComp(remoteInfo(), loadedComp as any);
    const dispatched: CompAction[] = [];
    const comp: any = new Remote({ dispatch: (action: CompAction) => dispatched.push(action), value: 789 });

    await comp.load();

    expect(dispatched).toHaveLength(1);
    const replaced = comp.reduce(dispatched[0]);
    expect(replaced).not.toBe(comp);
    expect(replaced.toJsonValue()).toBe(789);
  });

  it("can be loaded again after the loader failed", async () => {
    const loader = jest
      .fn()
      .mockRejectedValueOnce(new Error(LOAD_ERROR))
      .mockImplementationOnce(loadedComp);
    const { comp, dispatched } = build(remoteInfo(), loader);

    await comp.load();
    expect(dispatched).toHaveLength(0);
    await comp.load();

    expect(loader).toHaveBeenCalledTimes(2);
    expect(dispatched).toHaveLength(1);
  });
});

describe("RemoteComp before it is loaded", () => {
  it("shows a skeleton as its property view", () => {
    const { comp } = build(remoteInfo(), loadedComp);

    const view = render(<>{comp.getPropertyView()}</>);

    expect(view.container.querySelector(".ant-skeleton")).toBeInTheDocument();
  });

  it("never sizes itself by its content", () => {
    expect(build(remoteInfo(), loadedComp).comp.autoHeight()).toBe(false);
  });

  it("exposes nothing", () => {
    const { comp } = build(remoteInfo(), loadedComp);

    expect(comp.exposingValues).toEqual({});
  });

  it("gives every instance its own view key, so rows of a list do not share one", () => {
    const first = build(remoteInfo(), loadedComp).comp.getView();
    const second = build(remoteInfo(), loadedComp).comp.getView();

    expect(first.key).toMatch(/^rvc\d+$/);
    expect(second.key).not.toBe(first.key);
  });

  it("keeps the same view key for the same instance", () => {
    const { comp } = build(remoteInfo(), loadedComp);

    expect(comp.getView().key).toBe(comp.getView().key);
  });
});
