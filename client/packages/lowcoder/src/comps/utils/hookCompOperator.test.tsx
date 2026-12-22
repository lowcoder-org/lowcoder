import { act } from "@testing-library/react";
import { mountAppRoot, type MountedAppRoot } from "test/compHarness.test.helpers";
import { stubClipboard } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { readFromClipboard, type LowcoderClipboardPayload } from "./gridCompOperator";
import { HookCompOperator } from "./hookCompOperator";

// cold app mounting runs slower under the full suite's load: each test that mounts an app has its own timeout
const TEST_TIMEOUT_MS = 20000;
const slowIt = (name: string, body: (() => Promise<unknown>) | (() => void)) =>
  it(name, body as jest.ProvidesCallback, TEST_TIMEOUT_MS);

const DRAWER_NAME = "drawer1";
const MODAL_NAME = "modal1";
const TOAST_NAME = "toast1";
const LOCAL_STORAGE_TYPE = "localStorage";

const DSL = {
  ui: { items: {}, layout: {} },
  hooks: [
    { compType: "drawer", name: DRAWER_NAME, comp: { visible: "false", title: "Drawer title" } },
    { compType: "modal", name: MODAL_NAME, comp: { visible: "false" } },
    { compType: "toast", name: TOAST_NAME, comp: {} },
    // a singleton hook (an app has one) that the dsl lists explicitly, so that it is among the hooks of the list view
    { compType: LOCAL_STORAGE_TYPE, name: LOCAL_STORAGE_TYPE, comp: {} },
  ],
};

async function setup() {
  setupUser();
  const clipboard = stubClipboard();
  const app = await mountAppRoot(DSL as any);
  return { clipboard, app };
}

const hookView = (app: MountedAppRoot) =>
  app.editorState().getHooksComp().getView() as any[];
const hookNames = (app: MountedAppRoot) => hookView(app).map((hook) => hook.children.name.getView() as string);
const hookNamed = (app: MountedAppRoot, name: string) => hookView(app).find((hook) => hook.children.name.getView() === name);
const singletonHookName = (app: MountedAppRoot) => {
  const hook = hookView(app).find((item) => item.children.compType.getView() === LOCAL_STORAGE_TYPE);
  if (!hook) {
    throw new Error("precondition: the dsl lists no singleton hook");
  }
  return hook.children.name.getView() as string;
};
const written = (clipboard: ReturnType<typeof stubClipboard>): LowcoderClipboardPayload => JSON.parse(clipboard.writes()[0]);

describe("HookCompOperator.copyComp", () => {
  slowIt("answers false and writes nothing when nothing is selected", async () => {
    const { clipboard, app } = await setup();
    expect(await HookCompOperator.copyComp(app.editorState())).toBe(false);
    expect(clipboard.writes()).toEqual([]);
  });

  slowIt("answers false when the selection holds no hook comp (a name that is no hook)", async () => {
    const { clipboard, app } = await setup();
    app.editorState().setSelectedCompNames(new Set(["somethingElse"]));
    expect(await HookCompOperator.copyComp(app.editorState())).toBe(false);
    expect(clipboard.writes()).toEqual([]);
  });

  slowIt("answers false for a singleton hook, which an app may have only once", async () => {
    const { clipboard, app } = await setup();
    app.editorState().setSelectedCompNames(new Set([singletonHookName(app)]));
    expect(await HookCompOperator.copyComp(app.editorState())).toBe(false);
    expect(clipboard.writes()).toEqual([]);
  });

  slowIt("writes the selected drawer as a hook item and no grid item", async () => {
    const { clipboard, app } = await setup();
    app.editorState().setSelectedCompNames(new Set([DRAWER_NAME]));

    expect(await HookCompOperator.copyComp(app.editorState())).toBe(true);

    const payload = written(clipboard);
    expect(payload.gridItems).toEqual([]);
    expect(payload.hookItems).toHaveLength(1);
    const [item] = payload.hookItems;
    expect(item.compType).toBe("drawer");
    expect(item.name).toBe(DRAWER_NAME);
    expect(item.comp.title).toBe("Drawer title");
    expect(item.fullValue).toMatchObject({ compType: "drawer", name: DRAWER_NAME });
  });

  slowIt("copies several selected hooks and skips the singleton among them", async () => {
    const { clipboard, app } = await setup();
    app.editorState().setSelectedCompNames(new Set([DRAWER_NAME, MODAL_NAME, singletonHookName(app)]));

    expect(await HookCompOperator.copyComp(app.editorState())).toBe(true);

    expect(written(clipboard).hookItems.map((item) => item.name).sort()).toEqual([DRAWER_NAME, MODAL_NAME]);
  });

  slowIt("copies a hook whose comp has nothing to renew (a toast)", async () => {
    const { clipboard, app } = await setup();
    app.editorState().setSelectedCompNames(new Set([TOAST_NAME]));

    expect(await HookCompOperator.copyComp(app.editorState())).toBe(true);

    const [item] = written(clipboard).hookItems;
    expect(item.compType).toBe("toast");
    expect(item.name).toBe(TOAST_NAME);
  });

  slowIt("answers false when the clipboard refuses the write", async () => {
    const { app } = await setup();
    app.editorState().setSelectedCompNames(new Set([DRAWER_NAME]));
    const spy = jest.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    registerRestorer(() => spy.mockRestore());
    expect(await HookCompOperator.copyComp(app.editorState())).toBe(false);
  });
});

describe("HookCompOperator.pasteFromPayload", () => {
  async function copiedHooks(app: MountedAppRoot, ...names: string[]) {
    app.editorState().setSelectedCompNames(new Set(names));
    await HookCompOperator.copyComp(app.editorState());
    const payload = await readFromClipboard();
    if (!payload) {
      throw new Error("precondition: the copy wrote nothing");
    }
    return payload;
  }

  slowIt("answers false for a payload without hook items and adds nothing", async () => {
    const { app } = await setup();
    const before = hookNames(app);
    expect(HookCompOperator.pasteFromPayload(app.editorState(), { hookItems: [] } as any)).toBe(false);
    expect(hookNames(app)).toEqual(before);
  });

  slowIt("pastes a drawer under a new name and selects it from the left panel", async () => {
    const { app } = await setup();
    const payload = await copiedHooks(app, DRAWER_NAME);
    const before = hookNames(app);

    await act(async () => {
      expect(HookCompOperator.pasteFromPayload(app.editorState(), payload)).toBe(true);
    });

    const added = hookNames(app).filter((name) => !before.includes(name));
    expect(added).toEqual(["drawer2"]);
    const pasted = hookNamed(app, "drawer2");
    expect(pasted.children.compType.getView()).toBe("drawer");
    expect(pasted.children.comp.children.title.getView()).toBe("Drawer title");
    expect(Array.from(app.editorState().selectedCompNames)).toEqual(["drawer2"]);
    expect(app.editorState().selectSource).toBe("leftPanel");
    // the original is not touched
    expect(hookNamed(app, DRAWER_NAME).children.comp.children.visible.getView().value).toBe(false);
  });

  // COV-DEF-504: the paste asks for `visible: true` (a boolean) but the control reads its value from a code string, so a pasted
  // drawer or modal is not opened, although `shouldOpenOverlayOnCreate` says it must be (plans/coverage-defects.md)
  describe.each([
    { type: "drawer", source: DRAWER_NAME, copy: "drawer2" },
    { type: "modal", source: MODAL_NAME, copy: "modal2" },
  ])("a pasted $type", ({ source, copy }) => {
    let app: MountedAppRoot;
    let openedAfterPaste: unknown;

    beforeEach(async () => {
      ({ app } = await setup());
      const payload = await copiedHooks(app, source);
      await act(async () => {
        HookCompOperator.pasteFromPayload(app.editorState(), payload);
      });
      openedAfterPaste = hookNamed(app, copy).children.comp.children.visible.getView().value;
    }, TEST_TIMEOUT_MS);

    it("exists beside the original with a readable visibility (precondition)", () => {
      expect(hookNames(app)).toEqual(expect.arrayContaining([source, copy]));
      expect(typeof openedAfterPaste).toBe("boolean");
    });

    it.failing(`COV-DEF-504 ${source} is opened when it is created`, () => {
      expect(openedAfterPaste).toBe(true);
    });
  });

  slowIt("pastes a hook that is no overlay as it was copied", async () => {
    const { app } = await setup();
    const payload = await copiedHooks(app, TOAST_NAME);

    await act(async () => {
      HookCompOperator.pasteFromPayload(app.editorState(), payload);
    });

    expect(hookNames(app)).toContain("toast2");
    expect(hookNamed(app, "toast2").children.compType.getView()).toBe("toast");
    expect(Array.from(app.editorState().selectedCompNames)).toEqual(["toast2"]);
  });

  slowIt("pastes several hooks, numbering each one, and selects all of them", async () => {
    const { app } = await setup();
    const payload = await copiedHooks(app, DRAWER_NAME, MODAL_NAME);

    await act(async () => {
      expect(HookCompOperator.pasteFromPayload(app.editorState(), payload)).toBe(true);
    });

    expect(Array.from(app.editorState().selectedCompNames).sort()).toEqual(["drawer2", "modal2"]);
  });

  slowIt("pastes a hook item that carries no full value from the comp value alone", async () => {
    const { app } = await setup();
    const payload = {
      hookItems: [{ compType: "toast", name: "foreign", comp: {} }],
    } as any;

    await act(async () => {
      expect(HookCompOperator.pasteFromPayload(app.editorState(), payload)).toBe(true);
    });

    expect(hookNames(app)).toContain("toast2");
  });
});
