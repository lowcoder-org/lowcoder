import { mountAppRoot, mountComp } from "test/compHarness.test.helpers";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ReactNode, useEffect, useState } from "react";
import Hotkeys from "hotkeys-js";
import { reduxStore } from "redux/store/store";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { mountGlobalInstances } from "test/modulesNav/modulesNav.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { trans } from "i18n";
import { QueryLibraryComp } from "./queryLibraryComp";

// A cold render plus a query run exceeds the default 5 s under a full parallel run (about 2 s alone).
const QUERY_RUN_TEST_TIMEOUT_MS = 20000;

const QUERY_ID = "lib-q1";
const OTHER_QUERY_ID = "lib-q2";
const QUERY_NAME = "query1";
const RESULT = 42;
/** The script is written so that its text differs from its result, which the result panel shows. */
const SCRIPT = "return 40 + 2";
const DELETE_REFRESH_DELAY_MS = 500;
const QUERY = { compType: "js", comp: { script: SCRIPT }, id: QUERY_ID, name: QUERY_NAME, triggerType: "manual" };
const VALUE = { query: QUERY, inputs: [{ name: "input1", description: "", value: "1" }] };

type Handlers = { onPublish: jest.Mock; onHistoryShow: jest.Mock; setModify: jest.Mock };

/** The property view of a library comp inside the editor providers; it is drawn again after every change of the comp. */
async function renderLibrary(value: any = VALUE, modify = false) {
  // mounting the editor installs its own key filter on the shared hotkeys library, which unmounting leaves in place
  const previousFilter = Hotkeys.filter;
  registerRestorer(() => {
    Hotkeys.filter = previousFilter;
  });
  const app = await mountAppRoot({ ui: { items: {}, layout: {} }, hooks: [] } as any);
  const mounted = await mountComp(QueryLibraryComp as any, value);
  const handlers: Handlers = { onPublish: jest.fn(), onHistoryShow: jest.fn(), setModify: jest.fn() };
  function Panel() {
    const [, setVersion] = useState(0);
    useEffect(() => {
      const refresh = () => setVersion((version) => version + 1);
      mounted.container.addChangeListener(refresh);
      return () => mounted.container.removeChangeListener(refresh);
    }, []);
    return <>{(mounted.comp() as any).propertyView({ ...handlers, modify })}</>;
  }
  const view = render(app.wrap(() => <Panel />));
  await screen.findByText(QUERY_NAME);
  return { app, mounted, view, handlers, user: setupUser(), comp: () => mounted.comp() as any };
}

const menuIcon = () => document.querySelector("svg[tabindex='-1']") as Element;
const runButton = () => screen.getByRole("button", { name: new RegExp(`${trans("queryLibrary.run")}$`) });

describe("QueryLibraryComp as a comp", () => {
  it("names its inputs for the code completion of the query", async () => {
    const mounted = await mountComp(QueryLibraryComp as any, { query: QUERY, inputs: [{ name: "a", description: "", value: "1" }, { name: "b", description: "", value: "2" }] } as any);

    const info = (mounted.comp() as any).nameAndExposingInfo();

    expect(Object.keys(info)).toEqual(["a", "b"]);
    expect(info.a.methods).toEqual({});
    expect(info.a.property).toBeDefined();
  });

  it("has no names to expose without inputs", async () => {
    const mounted = await mountComp(QueryLibraryComp as any, { query: QUERY, inputs: [] } as any);

    expect((mounted.comp() as any).nameAndExposingInfo()).toEqual({});
  });

  it("offers the query editor as the query property view", async () => {
    const mounted = await mountComp(QueryLibraryComp as any, VALUE as any);
    const app = await mountAppRoot({ ui: { items: {}, layout: {} }, hooks: [] } as any);

    render(app.wrap(() => <>{(mounted.comp() as any).getQueryPropertyView()}</>));

    expect(await screen.findByText(trans("query.chooseDataSource"))).toBeInTheDocument();
  });
});

describe("QueryLibraryComp property view", () => {
  it("shows the query name as the title and the run button", async () => {
    await renderLibrary();

    expect(screen.getByText(QUERY_NAME)).toBeInTheDocument();
    expect(runButton()).toBeInTheDocument();
  });

  it("lists the inputs of the query in the right panel, next to the data source structure", async () => {
    await renderLibrary();

    expect(screen.getByText(trans("prop.inputs"))).toBeInTheDocument();
    expect(screen.getByText(trans("prop.meta"))).toBeInTheDocument();
    expect(screen.getByText("input1")).toBeInTheDocument();
  });

  it("does not show a result before the query has run", async () => {
    await renderLibrary();

    expect(screen.queryByText(String(RESULT))).toBeNull();
  });

  it("runs the query when the run button is clicked and shows its result panel", async () => {
    const { user } = await renderLibrary();

    await user.click(runButton());

    expect(await screen.findByText(String(RESULT))).toBeInTheDocument();
  }, QUERY_RUN_TEST_TIMEOUT_MS);

  it("closes the result panel through its close icon", async () => {
    const { user } = await renderLibrary();
    await user.click(runButton());
    const result = await screen.findByText(String(RESULT));
    const panel = result.closest(".react-resizable") as HTMLElement;
    const icons = panel.querySelectorAll("svg");

    await user.click(icons[icons.length - 1]);

    await waitFor(() => expect(screen.queryByText(String(RESULT))).toBeNull());
  }, QUERY_RUN_TEST_TIMEOUT_MS);

  it("runs the query on command+enter", async () => {
    const { user } = await renderLibrary();

    // hotkeys-js reads the legacy key codes: 91 is the command key, 13 is enter
    try {
      fireEvent.keyDown(document.body, { key: "Meta", code: "MetaLeft", keyCode: 91, metaKey: true });
      fireEvent.keyDown(document.body, { key: "Enter", code: "Enter", keyCode: 13, metaKey: true });
    } finally {
      fireEvent.keyUp(document.body, { key: "Enter", code: "Enter", keyCode: 13, metaKey: true });
      fireEvent.keyUp(document.body, { key: "Meta", code: "MetaLeft", keyCode: 91 });
    }

    expect(await screen.findByText(String(RESULT))).toBeInTheDocument();
  });

  it("does not run the query on enter alone", async () => {
    const { user, comp } = await renderLibrary();

    await user.keyboard("{Enter}");

    expect(comp().children.query.children.isFetching.getView()).toBe(false);
    expect(screen.queryByText(String(RESULT))).toBeNull();
  });

  it("hides the result again when another query is shown", async () => {
    const { user, comp, mounted } = await renderLibrary();
    await user.click(runButton());
    await screen.findByText(String(RESULT));

    act(() => {
      comp().children.query.children.id.dispatchChangeValueAction(OTHER_QUERY_ID);
    });

    await waitFor(() => expect(screen.queryByText(String(RESULT))).toBeNull());
    expect(mounted.comp().children.query.children.id.getView()).toBe(OTHER_QUERY_ID);
  });

  describe("renaming", () => {
    const titleBox = () => screen.getByDisplayValue(QUERY_NAME) as HTMLInputElement;

    it("renames the query when another name is entered in the title", async () => {
      const { user, comp } = await renderLibrary();

      await user.click(screen.getByText(QUERY_NAME));
      const box = titleBox();
      await user.clear(box);
      await user.type(box, "renamedQuery{Enter}");

      await waitFor(() => expect(comp().children.query.children.name.getView()).toBe("renamedQuery"));
    });

    it("does not dispatch a rename when the name is entered unchanged", async () => {
      const { user, mounted } = await renderLibrary();
      const dispatch = jest.spyOn(mounted.comp(), "dispatch");
      registerRestorer(() => dispatch.mockRestore());

      await user.click(screen.getByText(QUERY_NAME));
      await user.keyboard("{Enter}");

      expect(dispatch).not.toHaveBeenCalled();
    });
  });

  describe("the menu next to the run button", () => {
    it("publishes through the handler it was given", async () => {
      const { user, handlers } = await renderLibrary();

      await user.click(menuIcon());
      await user.click(await screen.findByText(trans("queryLibrary.publish")));

      expect(handlers.onPublish).toHaveBeenCalledTimes(1);
      expect(handlers.onHistoryShow).not.toHaveBeenCalled();
    });

    it("shows the history through the handler it was given", async () => {
      const { user, handlers } = await renderLibrary();

      await user.click(menuIcon());
      await user.click(await screen.findByText(trans("queryLibrary.historyVersion")));

      expect(handlers.onHistoryShow).toHaveBeenCalledTimes(1);
      expect(handlers.onPublish).not.toHaveBeenCalled();
    });

    describe("delete", () => {
      let dispatched: jest.SpyInstance;
      beforeEach(() => {
        dispatched = jest.spyOn(reduxStore, "dispatch");
        registerRestorer(() => dispatched.mockRestore());
        mountGlobalInstances();
      });
      const deleteActions = () => dispatched.mock.calls.map(([action]) => action).filter((action) => action.type === ReduxActionTypes.DELETE_QUERY_LIBRARY_INIT);

      async function askToDelete() {
        const rendered = await renderLibrary(VALUE, true);
        await rendered.user.click(menuIcon());
        await rendered.user.click(await screen.findByText(trans("delete")));
        return rendered;
      }

      it("asks for confirmation first, and deletes nothing yet", async () => {
        await askToDelete();

        expect(await screen.findByText(trans("queryLibrary.deleteQueryLabel"))).toBeInTheDocument();
        expect(screen.getByText(trans("queryLibrary.deleteQueryContent"))).toBeInTheDocument();
        expect(deleteActions()).toHaveLength(0);
      });

      it("deletes the library query once confirmed, and asks the list to refresh a moment later", async () => {
        const { user, handlers } = await askToDelete();
        // the refresh is a timer of its own delay: hold it back, so that what happens before it is observed without racing it
        const held: Array<() => void> = [];
        const original = window.setTimeout;
        const timer = jest.spyOn(window, "setTimeout").mockImplementation(((callback: () => void, delay?: number, ...args: unknown[]) => {
          if (delay === DELETE_REFRESH_DELAY_MS) {
            held.push(callback);
            return 0;
          }
          return original(callback, delay, ...args);
        }) as unknown as typeof window.setTimeout);
        registerRestorer(() => timer.mockRestore());

        await user.click(await screen.findByRole("button", { name: trans("delete") }));

        expect(deleteActions()).toEqual([
          { type: ReduxActionTypes.DELETE_QUERY_LIBRARY_INIT, payload: { queryLibraryId: QUERY_ID } },
        ]);
        expect(held).toHaveLength(1);
        expect(handlers.setModify).not.toHaveBeenCalled();
        held[0]();
        expect(handlers.setModify).toHaveBeenCalledTimes(1);
        expect(handlers.setModify).toHaveBeenCalledWith(false);
      });

      it("deletes nothing when the confirmation is cancelled", async () => {
        const { user, handlers } = await askToDelete();

        await user.click(await screen.findByRole("button", { name: trans("cancel") }));

        expect(deleteActions()).toHaveLength(0);
        expect(handlers.setModify).not.toHaveBeenCalled();
      });
    });
  });
});
