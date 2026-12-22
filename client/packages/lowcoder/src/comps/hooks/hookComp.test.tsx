// the helper comes first: it replaces the production store module with the test store before anything else imports it
import { mountAppRoot } from "test/compHarness.test.helpers";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef } from "react";
import _ from "lodash";
import { reduxStore } from "redux/store/store";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { defaultCurrentUser, defaultUser } from "constants/userConstants";
import dayjs from "dayjs";
import { HookComp } from "./hookComp";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";
import { COLD_RENDER_TIMEOUT_MS, hookNamed, MODAL_NAME, overlayHooksDsl } from "test/hooks/hooks.test.helpers";

const TITLE_HOOK = "pageTitle";
const PAGE_TITLE = "Orders overview";
const ONE_SECOND_MS = 1000;
const START_TIME_MS = Date.UTC(2026, 0, 2, 3, 4, 5);

async function mountWithTitle(title: string = PAGE_TITLE) {
  const dsl = overlayHooksDsl(false);
  dsl.hooks.unshift({ compType: "title", name: TITLE_HOOK, comp: { title } } as any);
  return mountAppRoot(dsl as any);
}

/** Renders every hook of the root, as the editor's hooks layer does, and lets the effects run. */
async function renderHooks(app: Awaited<ReturnType<typeof mountAppRoot>>) {
  const view = app.render({
    views: (root: any) => (
      <>
        {Object.values(root.children.hooks.children).map((hook: any, index) => (
          <div key={index} data-testid={`hook-${hook.children.name.getView()}`}>
            {hook.getView()}
          </div>
        ))}
      </>
    ),
  });
  await act(async () => {});
  return view;
}

/** What the hook with this name exposes, read the way the evaluation of the app does. */
const exposed = (app: Awaited<ReturnType<typeof mountAppRoot>>, name: string) =>
  (app.root().children.hooks as any).nameAndExposingInfo()[name].propertyValue;

describe("HookComp as a wrapper of the hook comp", () => {
  test("is a HookComp in the list of the root", async () => {
    const app = await mountWithTitle();

    expect(hookNamed(app.root(), TITLE_HOOK)).toBeInstanceOf(HookComp);
  });

  test("exposingInfo is the exposing info of the comp inside", async () => {
    const app = await mountWithTitle();
    const hook = hookNamed(app.root(), TITLE_HOOK);

    const app2 = await mountAppRoot(overlayHooksDsl(false) as any);
    const storage = hookNamed(app2.root(), "localStorage");
    expect(storage.exposingInfo().propertyDesc).toEqual(storage.children.comp.exposingInfo().propertyDesc);
    expect(Object.keys(storage.exposingInfo().propertyDesc)).toEqual(["values"]);
    expect(Object.keys(storage.exposingInfo().methods)).toEqual(["setItem", "removeItem", "clear"]);
    expect(Object.keys(hook.exposingInfo().methods)).toEqual([]);
  });

  test("getRef is the ref of the comp inside, and nothing for a comp without one", async () => {
    const app = await mountWithTitle();
    const hook = hookNamed(app.root(), TITLE_HOOK);
    expect(hook.getRef()).toBeUndefined();

    const ref = createRef<HTMLDivElement>();
    const getRef = jest.spyOn(hook.children.comp, "getRef").mockReturnValue(ref);
    registerRestorer(() => getRef.mockRestore());

    expect(hook.getRef()).toBe(ref);
  });

  test.each(["utils", "message", "_", "dayjs"])("the %s hook has no view, so there is nothing to wrap", async (name) => {
    const app = await mountWithTitle();

    expect(hookNamed(app.root(), name).getView()).toBeNull();
  });

  test("a hook with a view function (title) is wrapped even though it draws nothing", async () => {
    const app = await mountWithTitle();
    const view = hookNamed(app.root(), TITLE_HOOK).getView();

    expect(view.props.compName).toBe(TITLE_HOOK);
    expect(view.type.name).toBe("SelectHookView");
  });
});

describe("HookComp view", () => {
  test("a hook with a view is wrapped, and a click on it selects the hook in the editor", async () => {
    const app = await mountAppRoot(overlayHooksDsl(false) as any);
    app.render({ views: (root: any) => <div data-testid="host">{hookNamed(root, MODAL_NAME).getView()}</div> });
    expect([...app.store.getState().selectedCompNames]).toEqual([]);

    fireEvent.click(screen.getByTestId("host").firstElementChild as Element);

    expect([...app.store.getState().selectedCompNames]).toEqual([MODAL_NAME]);
  }, COLD_RENDER_TIMEOUT_MS);

  test("the property view shows the name of the hook and the property view of its comp", async () => {
    const app = await mountWithTitle();
    const hook = hookNamed(app.root(), TITLE_HOOK);
    app.editorState().setSelectedCompNames(new Set([TITLE_HOOK]));

    render(app.wrap(() => hook.getPropertyView()));

    expect(await screen.findByText(TITLE_HOOK)).toBeInTheDocument();
    expect(await screen.findByText("Title")).toBeInTheDocument();
  }, COLD_RENDER_TIMEOUT_MS);
});

describe("built-in hooks", () => {
  describe("what the title hook exposes to the rest of the app", () => {
    const TEXT_PREFIX = "T=";
    let app: Awaited<ReturnType<typeof mountAppRoot>>;
    const pageButtonText = () => (app.root().children.ui as any).getAllCompItems().p1.children.comp.children.text.getView();

    beforeEach(async () => {
      const dsl: any = overlayHooksDsl(false);
      dsl.hooks.unshift({ compType: "title", name: TITLE_HOOK, comp: { title: PAGE_TITLE } });
      dsl.ui.items.p1.comp.text = `${TEXT_PREFIX}{{${TITLE_HOOK}.title}}|{{_.VERSION}}`;
      app = await mountAppRoot(dsl);
      const before = document.title;
      registerRestorer(() => {
        document.title = before;
      });
      await renderHooks(app);
      await act(async () => {
        app.flush();
      });
    });

    it("evaluates {{title.title}} in another comp to the title the hook sets, next to a reference to another hook", () => {
      expect(document.title).toBe(PAGE_TITLE);
      expect(pageButtonText()).toBe(`${TEXT_PREFIX}${PAGE_TITLE}|${_.VERSION}`);
    });
  });

  test("the title hook sets the document title and follows its value", async () => {
    const app = await mountWithTitle();
    const before = document.title;
    registerRestorer(() => {
      document.title = before;
    });

    await renderHooks(app);
    expect(document.title).toBe(PAGE_TITLE);

    act(() => {
      hookNamed(app.root(), TITLE_HOOK).children.comp.children.title.dispatchChangeValueAction("Second title");
    });
    await act(async () => {});
    expect(document.title).toBe("Second title");
  });

  test("the lodash hook exposes lodash and the page gets it as window._", async () => {
    const app = await mountWithTitle();

    expect(exposed(app, "_")).toBe(_);
    expect((window as any)._).toBe(_);
  });

  test("the dayjs hook exposes dayjs, and the old moment hook type resolves to the same library", async () => {
    const dsl = overlayHooksDsl(false);
    dsl.hooks.push({ compType: "momentJsLib", name: "oldMoment", comp: {} } as any);
    const app = await mountAppRoot(dsl as any);

    expect(exposed(app, "dayjs")).toBe(dayjs);
    expect(exposed(app, "oldMoment")).toBe(dayjs);
    expect((window as any).dayjs).toBe(dayjs);
  });

  test("the window size hook exposes the size of the window and follows a resize", async () => {
    const dsl = overlayHooksDsl(false);
    dsl.hooks.push({ compType: "windowSize", name: "windowSize", comp: {} } as any);
    const app = await mountAppRoot(dsl as any);
    restoreProperty(window, "innerWidth", Object.getOwnPropertyDescriptor(window, "innerWidth"));
    restoreProperty(window, "innerHeight", Object.getOwnPropertyDescriptor(window, "innerHeight"));
    await renderHooks(app);
    expect(exposed(app, "windowSize")).toEqual({ width: window.innerWidth, height: window.innerHeight });

    act(() => {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: 501 });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: 402 });
      window.dispatchEvent(new Event("resize"));
    });
    await waitFor(() => expect(exposed(app, "windowSize")).toEqual({ width: 501, height: 402 }));
  });

  test("the current time hook starts at 0 and exposes the time once a second", async () => {
    jest.useFakeTimers({ now: START_TIME_MS });
    registerRestorer(() => jest.useRealTimers());
    const dsl = overlayHooksDsl(false);
    dsl.hooks.push({ compType: "currentTime", name: "clock", comp: {} } as any);
    const app = await mountAppRoot(dsl as any);
    await renderHooks(app);
    expect(exposed(app, "clock")).toEqual({ time: 0 });

    await act(async () => {
      jest.advanceTimersByTime(ONE_SECOND_MS - 1);
    });
    expect(exposed(app, "clock")).toEqual({ time: 0 });

    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(exposed(app, "clock")).toEqual({ time: START_TIME_MS + ONE_SECOND_MS });

    await act(async () => {
      jest.advanceTimersByTime(ONE_SECOND_MS);
    });
    expect(exposed(app, "clock")).toEqual({ time: START_TIME_MS + 2 * ONE_SECOND_MS });
  });

  test("the current time hook stops its timer when it unmounts", async () => {
    jest.useFakeTimers({ now: START_TIME_MS });
    registerRestorer(() => jest.useRealTimers());
    const dsl = overlayHooksDsl(false);
    dsl.hooks.push({ compType: "currentTime", name: "clock", comp: {} } as any);
    const app = await mountAppRoot(dsl as any);
    const view = await renderHooks(app);
    const before = jest.getTimerCount();

    view.unmount();

    expect(jest.getTimerCount()).toBeLessThan(before);
  });

  test("the current user hook exposes the user of the store with the password flag", async () => {
    const app = await mountAppRoot(overlayHooksDsl(false) as any);
    await renderHooks(app);
    expect(exposed(app, "currentUser")).toMatchObject({ id: "", hasPassword: false });

    act(() => {
      reduxStore.dispatch({
        type: ReduxActionTypes.FETCH_CURRENT_USER_SUCCESS,
        payload: { ...defaultCurrentUser, id: "u-77", name: "Rita", email: "rita@example.com" },
      });
      reduxStore.dispatch({ type: ReduxActionTypes.FETCH_USER_DETAILS_SUCCESS, payload: { ...defaultUser, id: "u-77", hasPassword: true } });
    });

    await waitFor(() => expect(exposed(app, "currentUser")).toMatchObject({ id: "u-77", name: "Rita", email: "rita@example.com", hasPassword: true }));
  });
});
