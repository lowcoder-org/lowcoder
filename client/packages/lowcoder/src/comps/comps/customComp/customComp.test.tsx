import { mountAppRoot, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { act, render, screen, waitFor } from "@testing-library/react";
import { CustomComp } from "comps/comps/customComp/customComp";
import { EventTypeEnum, MethodNameEnum } from "comps/comps/customComp/types";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";
import { trans } from "i18n";

const CODE = "<div id='root'></div>";
const MODEL = { name: "Ada", text: "hello", query: "query1" };
/** The model as the saved app holds it: the expression of its default value. */
const MODEL_DSL = JSON.stringify(MODEL);
const OTHER_HOST_ID = "someone-else";

/** The iframe of the rendered comp and a recording `postMessage` on its window (the iframe is the sandbox of the comp's code). */
function iframeOf(container: HTMLElement) {
  const iframe = container.querySelector("iframe") as HTMLIFrameElement;
  const post = jest.spyOn(iframe.contentWindow as Window, "postMessage").mockImplementation(() => {});
  registerRestorer(() => post.mockRestore());
  return { iframe, post };
}

/** A message from the iframe to the host, as the SDK inside the iframe sends it. */
function messageFromIframe(data: unknown) {
  act(() => {
    window.dispatchEvent(new MessageEvent("message", { data }));
  });
}
const sentMessages = (post: jest.SpyInstance) => post.mock.calls.map(([message]) => message);
const repliesTo = (post: jest.SpyInstance, id: string) => sentMessages(post).filter((m) => m?.type === EventTypeEnum.Invoke && m.payload.id === id);

/** The id the comp gave itself: the page learns it from the init message it gets when it has loaded. */
function hostIdOf(iframe: HTMLIFrameElement, post: jest.SpyInstance) {
  act(() => {
    iframe.dispatchEvent(new Event("load"));
  });
  const init = sentMessages(post).find((message) => message?.type === EventTypeEnum.Init);
  post.mockClear();
  return init.payload.hostId as string;
}

const invoke = (hostId: string, method: string, data: unknown, id = "call-1") => ({
  type: EventTypeEnum.Invoke,
  hostId,
  payload: { id, method, data },
});

function setBuild(options: { bundleType?: string; nodeEnv?: string }) {
  const previousEnv = process.env.NODE_ENV;
  const bundleDescriptor = Object.getOwnPropertyDescriptor(globalThis, "REACT_APP_BUNDLE_TYPE");
  if (options.nodeEnv !== undefined) {
    process.env.NODE_ENV = options.nodeEnv;
    registerRestorer(() => {
      process.env.NODE_ENV = previousEnv;
    });
  }
  if (options.bundleType !== undefined) {
    (globalThis as any).REACT_APP_BUNDLE_TYPE = options.bundleType;
    restoreProperty(globalThis, "REACT_APP_BUNDLE_TYPE", bundleDescriptor);
  }
}

const TIME_STAMPED = (base: string) => new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\?_t=\\d+$`);

describe("CustomComp iframe", () => {
  it("loads the host page of the custom component from the SDK address while developing, with a time stamp", async () => {
    const { view } = await renderCompView(CustomComp, { code: CODE, model: MODEL_DSL });

    const iframe = view.container.querySelector("iframe") as HTMLIFrameElement;
    expect(iframe).toHaveAttribute("title", "custom-comp");
    expect(iframe.getAttribute("src")).toMatch(TIME_STAMPED(trans("customComponent.entryUrl")));
  });

  it("loads the host page from the own server in a production app", async () => {
    setBuild({ bundleType: "app", nodeEnv: "production" });
    const { view } = await renderCompView(CustomComp, { code: CODE, model: MODEL_DSL });

    const iframe = view.container.querySelector("iframe") as HTMLIFrameElement;
    expect(iframe.getAttribute("src")).toMatch(TIME_STAMPED(`${window.location.origin}/custom_component/custom_component.html`));
  });

  it("loads the host page from the SDK address in an SDK build, also in production", async () => {
    setBuild({ bundleType: "sdk", nodeEnv: "production" });
    const { view } = await renderCompView(CustomComp, { code: CODE, model: MODEL_DSL });

    expect((view.container.querySelector("iframe") as HTMLIFrameElement).getAttribute("src")).toMatch(
      TIME_STAMPED(trans("customComponent.entryUrl"))
    );
  });

  it("sends the code and its own id to the page when the page has loaded", async () => {
    const { view } = await renderCompView(CustomComp, { code: CODE, model: MODEL_DSL });
    const { iframe, post } = iframeOf(view.container);

    act(() => {
      iframe.dispatchEvent(new Event("load"));
    });

    const messages = sentMessages(post).filter((message) => message.type === EventTypeEnum.Init);
    expect(messages).toHaveLength(1);
    expect(messages[0].payload.code).toBe(CODE);
    expect(messages[0].payload.hostId).toMatch(/^\d+$/);
  });

  it("loads the page again, and sends the new code once it has loaded, when the code changes", async () => {
    const { view, comp, settle } = await renderCompView(CustomComp, { code: CODE, model: MODEL_DSL });
    const iframe = view.container.querySelector("iframe") as HTMLIFrameElement;
    const setAttribute = jest.spyOn(iframe, "setAttribute");
    registerRestorer(() => setAttribute.mockRestore());

    act(() => {
      comp().children.code.dispatchChangeValueAction("<p>new</p>");
    });
    await settle();
    // Setting a new src navigates the iframe: it gets a new window, so listen on that one.
    const { post: postAfterReload } = iframeOf(view.container);
    act(() => {
      iframe.dispatchEvent(new Event("load"));
    });

    const srcWrites = setAttribute.mock.calls.filter(([name]) => name === "src");
    expect(srcWrites).toHaveLength(1);
    expect(srcWrites[0][1]).toMatch(/\?_t=\d+$/);
    const init = sentMessages(postAfterReload).filter((message) => message.type === EventTypeEnum.Init);
    expect(init[init.length - 1].payload.code).toBe("<p>new</p>");
  });
});

describe("CustomComp conversation with its page", () => {
  async function open(model: string = MODEL_DSL) {
    const rendered = await renderCompView(CustomComp, { code: CODE, model });
    const { iframe, post } = iframeOf(rendered.view.container);
    const hostId = hostIdOf(iframe, post);
    return { ...rendered, iframe, post, hostId };
  }

  it("answers getModel with the current model", async () => {
    const { post, hostId } = await open();

    messageFromIframe(invoke(hostId, MethodNameEnum.GetModel, {}));

    await waitFor(() => expect(repliesTo(post, "call-1")).toHaveLength(1));
    expect(repliesTo(post, "call-1")[0]).toEqual({
      type: EventTypeEnum.Invoke,
      payload: { id: "call-1", method: MethodNameEnum.GetModel, response: MODEL },
    });
  });

  it("merges what updateModel gets into the model, tells the page, stores it, and answers with the new model", async () => {
    const { post, comp, settle, hostId } = await open();

    messageFromIframe(invoke(hostId, MethodNameEnum.UpdateModel, { text: "changed" }, "call-2"));

    const expected = { ...MODEL, text: "changed" };
    await waitFor(() => expect(repliesTo(post, "call-2")).toHaveLength(1));
    expect(repliesTo(post, "call-2")[0].payload.response).toEqual(expected);
    expect(sentMessages(post)).toContainEqual({ type: EventTypeEnum.Data, payload: { model: expected } });
    await settle();
    expect(comp().children.model.getView().value).toEqual(expected);
  });

  it("sends the model to the page again when it changes outside of the page", async () => {
    const { post, comp, settle } = await open();
    const outside = { name: "Grace", text: "other", query: "q" };

    act(() => {
      comp().children.model.children.defaultValue.dispatchChangeValueAction(JSON.stringify(outside));
    });
    await settle();

    const dataMessages = sentMessages(post).filter((m) => m?.type === EventTypeEnum.Data);
    expect(dataMessages[dataMessages.length - 1].payload.model).toEqual(outside);
  });

  it("answers getModel with the model the page stored, not the one it started with", async () => {
    const { post, hostId } = await open();
    messageFromIframe(invoke(hostId, MethodNameEnum.UpdateModel, { name: "Grace" }, "first"));
    await waitFor(() => expect(repliesTo(post, "first")).toHaveLength(1));

    messageFromIframe(invoke(hostId, MethodNameEnum.GetModel, {}, "second"));

    await waitFor(() => expect(repliesTo(post, "second")).toHaveLength(1));
    expect(repliesTo(post, "second")[0].payload.response).toEqual({ ...MODEL, name: "Grace" });
  });

  describe.each([
    ["no type", (hostId: string) => ({ hostId, payload: { id: "x", method: "getModel" } })],
    ["no payload", (hostId: string) => ({ type: EventTypeEnum.Invoke, hostId })],
    ["no host id", () => ({ type: EventTypeEnum.Invoke, payload: { id: "x", method: "getModel" } })],
    ["another host", () => invoke(OTHER_HOST_ID, MethodNameEnum.GetModel, {}, "x")],
    ["a type that is not an invoke", (hostId: string) => ({ type: EventTypeEnum.Data, hostId, payload: { id: "x", method: "getModel" } })],
    ["a method that does not exist", (hostId: string) => invoke(hostId, "deleteEverything", {}, "x")],
  ])("a message with %s", (_label, build) => {
    it("is ignored: nothing is sent back", async () => {
      const { post, hostId } = await open();

      messageFromIframe(build(hostId));

      await act(async () => {
        await Promise.resolve();
      });
      expect(sentMessages(post).filter((m) => m?.type === EventTypeEnum.Invoke)).toHaveLength(0);
    });
  });

  describe("a message naming a method every object has, like constructor", () => {
    let uncaught: ErrorEvent[];
    let session: Awaited<ReturnType<typeof open>>;
    beforeEach(async () => {
      uncaught = [];
      const collect = (event: ErrorEvent) => {
        event.preventDefault();
        uncaught.push(event);
      };
      window.addEventListener("error", collect);
      registerRestorer(() => window.removeEventListener("error", collect));
      session = await open();
    });

    it("precondition: the session works, a known method is answered and raises no uncaught error", async () => {
      messageFromIframe(invoke(session.hostId, MethodNameEnum.GetModel, {}, "known"));

      await waitFor(() => expect(repliesTo(session.post, "known")).toHaveLength(1));
      expect(uncaught).toHaveLength(0);
    });

    // COV-DEF-306: the page can crash the host handler with an inherited method name (plans/coverage-defects.md)
    it.failing("COV-DEF-306 is ignored without an uncaught error, like any unknown method", () => {
      messageFromIframe(invoke(session.hostId, "constructor", {}, "inherited"));

      expect(uncaught).toHaveLength(0);
      expect(repliesTo(session.post, "inherited")).toHaveLength(0);
    });
  });

  it("stops listening once the comp is removed", async () => {
    const { post, unmount, hostId } = await open();
    unmount();

    messageFromIframe(invoke(hostId, MethodNameEnum.GetModel, {}, "late"));

    await act(async () => {
      await Promise.resolve();
    });
    expect(repliesTo(post, "late")).toHaveLength(0);
  });
});

describe("CustomComp running queries of the app", () => {
  const APP = {
    ui: { items: { c1: { compType: "custom", comp: { code: CODE, model: MODEL_DSL }, name: "custom1" } } },
    hooks: [],
    queries: [
      { compType: "js", comp: { script: "return 40 + n" }, id: "q-add", name: "addQuery", triggerType: "manual" },
      { compType: "js", comp: { script: "throw new Error('boom')" }, id: "q-fail", name: "failingQuery", triggerType: "manual" },
    ],
  };

  async function openInApp() {
    const app = await mountAppRoot(APP as any);
    const custom = () => app.root().children.ui.getAllCompItems()["c1"].children.comp as any;
    const view = render(app.wrap(() => <>{custom().getView()}</>));
    const { iframe, post } = iframeOf(view.container);
    return { app, post, hostId: hostIdOf(iframe, post) };
  }

  it("runs the query the page asks for with its parameters and hands back its result", async () => {
    const { post, hostId } = await openInApp();

    messageFromIframe(invoke(hostId, MethodNameEnum.RunQuery, { queryName: { queryName: "addQuery", params: { n: 2 } } }, "q-1"));

    await waitFor(() => expect(repliesTo(post, "q-1")).toHaveLength(1));
    expect(repliesTo(post, "q-1")[0].payload.response).toBe(42);
  });

  it("answers with an empty object when the query does not exist", async () => {
    const { post, hostId } = await openInApp();

    messageFromIframe(invoke(hostId, MethodNameEnum.RunQuery, { queryName: { queryName: "noSuchQuery", params: {} } }, "q-2"));

    await waitFor(() => expect(repliesTo(post, "q-2")).toHaveLength(1));
    expect(repliesTo(post, "q-2")[0].payload.response).toEqual({});
  });

  it("answers with an empty object when the query fails, after the query has run and failed", async () => {
    const { app, post, hostId } = await openInApp();
    const failing = () =>
      app
        .root()
        .children.queries.getView()
        .find((query: any) => query.children.name.getView() === "failingQuery");
    expect(failing()).toBeDefined();

    messageFromIframe(invoke(hostId, MethodNameEnum.RunQuery, { queryName: { queryName: "failingQuery", params: {} } }, "q-3"));

    await waitFor(() => expect(repliesTo(post, "q-3")).toHaveLength(1));
    expect(repliesTo(post, "q-3")[0].payload.response).toEqual({});
    // the empty reply is the failure of this query, not a missing one
    expect(failing()!.children.lastQueryStartTime.getView()).toBeGreaterThan(0);
  });
});

describe("CustomComp property view and exposed values", () => {
  it("offers the data and the code in the full editor mode", async () => {
    await renderPropertyView(CustomComp, { code: CODE, model: MODEL_DSL }, { editorModeStatus: "both" });

    expect(screen.getByText(trans("customComp.data"))).toBeInTheDocument();
    expect(screen.getByText(trans("customComp.code"))).toBeInTheDocument();
  });

  it("offers the same in the logic mode", async () => {
    await renderPropertyView(CustomComp, { code: CODE, model: MODEL_DSL }, { editorModeStatus: "logic" });

    expect(screen.getByText(trans("customComp.code"))).toBeInTheDocument();
  });

  it("offers nothing in the layout mode", async () => {
    await renderPropertyView(CustomComp, { code: CODE, model: MODEL_DSL }, { editorModeStatus: "layout" });

    expect(screen.queryByText(trans("customComp.code"))).toBeNull();
    expect(screen.queryByText(trans("customComp.data"))).toBeNull();
  });

  it("exposes the model, the code and the hidden state", async () => {
    const { comp } = await renderCompView(CustomComp, { code: CODE, model: MODEL_DSL, hidden: "true" });

    const exposed = (comp() as any).exposingValues;
    expect(exposed.model).toEqual(MODEL);
    expect(exposed.code).toBe(CODE);
    expect(exposed.hidden).toBe(true);
  });

  it("does not take its height from its content", async () => {
    const { comp } = await renderCompView(CustomComp, { code: CODE, model: MODEL_DSL });

    expect((comp() as any).autoHeight()).toBe(false);
  });
});
