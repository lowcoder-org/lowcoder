import { act } from "@testing-library/react";
import { CustomModal } from "lowcoder-design";
import { DEFAULT_POSITION_PARAMS } from "layout";
import { trans } from "i18n";
import { pasteKey, undoKey } from "util/keyUtils";
import { APPLICATION_VIEW_URL } from "constants/routesURL";
import { mountAppRoot, type MountedAppRoot } from "test/compHarness.test.helpers";
import { stubClipboard } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { simpleContainerData } from "comps/comps/containerComp/containerFixtures.test.helpers";
import { GridCompOperator, readFromClipboard, writeHookOnlyToClipboard } from "./gridCompOperator";

const mockMessage = { info: jest.fn(), warning: jest.fn(), error: jest.fn(), success: jest.fn() };
jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: {
    info: (...args: unknown[]) => mockMessage.info(...args),
    warning: (...args: unknown[]) => mockMessage.warning(...args),
    error: (...args: unknown[]) => mockMessage.error(...args),
    success: (...args: unknown[]) => mockMessage.success(...args),
  },
}));

const mockLatestVersion = jest.fn();
jest.mock("./remote", () => ({
  ...jest.requireActual("./remote"),
  getLatestVersion: (...args: unknown[]) => mockLatestVersion(...args),
}));

// cold antd and editor mounting run slower under the full suite's load: each test that mounts an app has its own timeout
const TEST_TIMEOUT_MS = 20000;
const slowIt = (name: string, body: (() => Promise<unknown>) | (() => void)) =>
  it(name, body as jest.ProvidesCallback, TEST_TIMEOUT_MS);

const CLIPBOARD_TYPE = "lowcoder-components";
const FIRST_ID = "t1";
const SECOND_ID = "t2";
const CONTAINER_ID = "c1";
const INNER_ID = "in1";
const FIRST_NAME = "text1";
const SECOND_NAME = "text2";
const CONTAINER_NAME = "container1";
const INNER_NAME = "innerText";
const DRAWER_NAME = "drawer1";
const SECOND_DRAWER_NAME = "drawer2";
const MODULE_NAME = "module1";
const MODULE_APP_ID = "module-app-1";
const REMOTE_NAME = "remote1";

const layoutOf = (id: string, x: number, y: number, w = 6, h = 5) => ({ i: id, x, y, w, h });

const DSL = {
  ui: {
    items: {
      [FIRST_ID]: { compType: "text", name: FIRST_NAME, comp: { text: "first" } },
      [SECOND_ID]: { compType: "text", name: SECOND_NAME, comp: { text: "second" } },
      [CONTAINER_ID]: {
        compType: "container",
        name: CONTAINER_NAME,
        comp: { container: { showHeader: false, body: { 0: { view: simpleContainerData([{ id: INNER_ID, name: INNER_NAME, text: "inner" }]) } } } },
      },
    },
    layout: {
      [FIRST_ID]: layoutOf(FIRST_ID, 3, 2),
      [SECOND_ID]: layoutOf(SECOND_ID, 9, 7),
      [CONTAINER_ID]: layoutOf(CONTAINER_ID, 0, 20, 12, 10),
    },
  },
  hooks: [
    { compType: "drawer", name: DRAWER_NAME, comp: { visible: "false" } },
    { compType: "drawer", name: SECOND_DRAWER_NAME, comp: { visible: "false" } },
  ],
};

type Payload = {
  type: string;
  version: number;
  timestamp: number;
  gridItems: Array<{ compType: string; comp: any; name: string; layout: any; isContainer: boolean }>;
  hookItems: unknown[];
  sourcePositionParams: unknown;
};

async function setup(dsl: unknown = DSL) {
  const user = setupUser();
  const clipboard = stubClipboard();
  const app = await mountAppRoot(dsl as any);
  return { user, clipboard, app };
}

const select = (app: MountedAppRoot, ...names: string[]) => {
  app.editorState().setSelectedCompNames(new Set(names));
  return app.editorState().selectedComps();
};
const pageContainer = (app: MountedAppRoot) => app.root().children.ui.getComp()!.realSimpleContainer()!;
const namesIn = (container: { children: { items: { children: Record<string, any> } } }) =>
  Object.values(container.children.items.children)
    .map((item: any) => item.children.name.getView() as string)
    .sort();
/** The names of the comps that sit directly on the page (not those inside a container). */
const uiNames = (app: MountedAppRoot) => namesIn(pageContainer(app));
const pageLayout = (app: MountedAppRoot) => pageContainer(app).children.layout.getView();
const pastedLayout = (app: MountedAppRoot) => Object.values(pageLayout(app)).find((item: any) => item.isDragging) as any;
/** The grid is measured in a browser; jsdom never measures it, so the test gives the page a width. */
const measurePage = (app: MountedAppRoot, containerWidth: number) =>
  act(() => {
    pageContainer(app).children.positionParams.dispatchChangeValueAction({ ...DEFAULT_POSITION_PARAMS, containerWidth });
  });
const written = (clipboard: ReturnType<typeof stubClipboard>): Payload => JSON.parse(clipboard.writes()[0]);
const withoutUiComp = (app: MountedAppRoot) => {
  const spy = jest.spyOn(app.editorState(), "getUIComp").mockReturnValue({ getComp: () => undefined } as any);
  registerRestorer(() => spy.mockRestore());
};

describe("readFromClipboard", () => {
  slowIt("returns the payload that was written by this operator", async () => {
    const { clipboard, app } = await setup();
    const comps = select(app, FIRST_NAME);
    await GridCompOperator.copyComp(app.editorState(), comps);
    const payload = await readFromClipboard();
    console.log(`[gridCompOperator] read back type=${payload?.type} version=${payload?.version}`);
    expect(payload?.type).toBe(CLIPBOARD_TYPE);
    expect(payload?.gridItems.map((item) => item.name)).toEqual([FIRST_NAME]);
    expect(await clipboard.readText()).toBe(JSON.stringify(payload));
  });

  it.each([
    { label: "empty text", text: "" },
    { label: "text that is not JSON", text: "{not json" },
    { label: "JSON of another type", text: JSON.stringify({ type: "other", version: 1 }) },
    { label: "JSON without a type", text: JSON.stringify({ version: 1 }) },
    { label: "a payload with version 0", text: JSON.stringify({ type: CLIPBOARD_TYPE, version: 0 }) },
    { label: "a payload without a version", text: JSON.stringify({ type: CLIPBOARD_TYPE }) },
    { label: "the JSON literal null", text: "null" },
  ])("returns null for $label", async ({ text }) => {
    await setup();
    await navigator.clipboard.writeText(text);
    expect(await readFromClipboard()).toBeNull();
  }, TEST_TIMEOUT_MS);

  slowIt("accepts a payload with the right type and any truthy version", async () => {
    await setup();
    const payload = { type: CLIPBOARD_TYPE, version: 7, gridItems: [], hookItems: [] };
    await navigator.clipboard.writeText(JSON.stringify(payload));
    expect(await readFromClipboard()).toEqual(payload);
  });

  slowIt("returns null when the clipboard cannot be read", async () => {
    await setup();
    const spy = jest.spyOn(navigator.clipboard, "readText").mockRejectedValue(new Error("denied"));
    registerRestorer(() => spy.mockRestore());
    expect(await readFromClipboard()).toBeNull();
  });
});

describe("writeHookOnlyToClipboard", () => {
  slowIt("writes a payload that holds only the hook items", async () => {
    const { clipboard } = await setup();
    const hookItems = [{ compType: "drawer", comp: { visible: true }, name: DRAWER_NAME, fullValue: { name: DRAWER_NAME } }];
    const before = Date.now();

    expect(await writeHookOnlyToClipboard(hookItems)).toBe(true);

    const payload = written(clipboard);
    expect(payload.type).toBe(CLIPBOARD_TYPE);
    expect(payload.version).toBe(1);
    expect(payload.timestamp).toBeGreaterThanOrEqual(before);
    expect(payload.gridItems).toEqual([]);
    expect(payload.hookItems).toEqual(hookItems);
    // Infinity does not survive JSON: the clipboard holds null for the unlimited row count
    expect(payload.sourcePositionParams).toEqual(JSON.parse(JSON.stringify(DEFAULT_POSITION_PARAMS)));
  });

  slowIt("answers false when the clipboard refuses the write", async () => {
    await setup();
    const spy = jest.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    registerRestorer(() => spy.mockRestore());
    expect(await writeHookOnlyToClipboard([])).toBe(false);
  });
});

describe("GridCompOperator.copyComp", () => {
  slowIt("writes the selected comp with its layout moved to the origin", async () => {
    const { clipboard, app } = await setup();
    const comps = select(app, FIRST_NAME);

    expect(await GridCompOperator.copyComp(app.editorState(), comps)).toBe(true);

    const payload = written(clipboard);
    expect(payload.type).toBe(CLIPBOARD_TYPE);
    expect(payload.hookItems).toEqual([]);
    expect(payload.gridItems).toHaveLength(1);
    const [item] = payload.gridItems;
    expect(item.compType).toBe("text");
    expect(item.name).toBe(FIRST_NAME);
    expect(item.isContainer).toBe(false);
    expect(item.comp.text).toBe("first");
    expect(item.layout).toMatchObject({ x: 0, y: 0, w: 6, h: 5 });
    expect(mockMessage.info).not.toHaveBeenCalled();
  });

  slowIt("keeps the relative offsets of several comps when it moves them to the origin", async () => {
    const { clipboard, app } = await setup();
    const comps = select(app, FIRST_NAME, SECOND_NAME);

    expect(await GridCompOperator.copyComp(app.editorState(), comps)).toBe(true);

    const layouts = Object.fromEntries(written(clipboard).gridItems.map((item) => [item.name, item.layout]));
    // first at (3,2), second at (9,7): the copy starts at the minimum x and y of the selection
    expect(layouts[FIRST_NAME]).toMatchObject({ x: 0, y: 0 });
    expect(layouts[SECOND_NAME]).toMatchObject({ x: 6, y: 5 });
  });

  slowIt("copies a container with its children and flags it as a container", async () => {
    const { clipboard, app } = await setup();
    const comps = select(app, CONTAINER_NAME);

    expect(await GridCompOperator.copyComp(app.editorState(), comps)).toBe(true);

    const [item] = written(clipboard).gridItems;
    expect(item.isContainer).toBe(true);
    expect(item.compType).toBe("container");
    const [inner] = Object.values(item.comp.container.body[0].view.items) as any[];
    expect(inner.comp.text).toBe("inner");
    // the copy renames the children, so the pasted container cannot clash with the original's children
    expect(inner.name).not.toBe(INNER_NAME);
  });

  slowIt("does nothing but tell the user when no comp is given", async () => {
    const { clipboard, app } = await setup();

    expect(await GridCompOperator.copyComp(app.editorState(), {})).toBe(false);

    expect(mockMessage.info).toHaveBeenCalledWith(trans("gridCompOperator.selectAtLeastOneComponent"));
    expect(clipboard.writes()).toEqual([]);
  });

  slowIt("does nothing but tell the user when the first comp is in no container", async () => {
    const { clipboard, app } = await setup();
    const comps = select(app, FIRST_NAME);

    expect(await GridCompOperator.copyComp(app.editorState(), { orphanKey: comps[FIRST_ID] })).toBe(false);

    expect(mockMessage.info).toHaveBeenCalledWith(trans("gridCompOperator.selectAtLeastOneComponent"));
    expect(clipboard.writes()).toEqual([]);
  });

  slowIt("does nothing when every given record lacks its comp", async () => {
    const { clipboard, app } = await setup();

    expect(await GridCompOperator.copyComp(app.editorState(), { [FIRST_ID]: undefined as any })).toBe(false);

    expect(mockMessage.info).toHaveBeenCalledWith(trans("gridCompOperator.selectAtLeastOneComponent"));
    expect(clipboard.writes()).toEqual([]);
  });

  slowIt("answers not supported when the app layout has no grid", async () => {
    const { clipboard, app } = await setup();
    const comps = select(app, FIRST_NAME);
    withoutUiComp(app);

    expect(await GridCompOperator.copyComp(app.editorState(), comps)).toBe(false);

    expect(mockMessage.info).toHaveBeenCalledWith(trans("gridCompOperator.notSupport"));
    expect(clipboard.writes()).toEqual([]);
  });

  slowIt("answers false when the clipboard write fails", async () => {
    const { app } = await setup();
    const comps = select(app, FIRST_NAME);
    const spy = jest.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    registerRestorer(() => spy.mockRestore());

    expect(await GridCompOperator.copyComp(app.editorState(), comps)).toBe(false);
  });
});

describe("GridCompOperator.pasteFromPayload", () => {
  async function copied(app: MountedAppRoot, ...names: string[]) {
    await GridCompOperator.copyComp(app.editorState(), select(app, ...names));
    const payload = await readFromClipboard();
    if (!payload) {
      throw new Error("precondition: the copy wrote nothing");
    }
    return payload;
  }

  slowIt("answers false for a payload without grid items and changes nothing", async () => {
    const { app } = await setup();
    const before = uiNames(app);

    expect(GridCompOperator.pasteFromPayload(app.editorState(), { gridItems: [] } as any)).toBe(false);

    expect(uiNames(app)).toEqual(before);
  });

  slowIt("throws on a payload that has no gridItems list at all (readFromClipboard lets such a payload through)", async () => {
    const { app } = await setup();
    expect(() => GridCompOperator.pasteFromPayload(app.editorState(), { type: CLIPBOARD_TYPE, version: 1 } as any)).toThrow(TypeError);
  });

  slowIt("pastes a copied comp under a new name, selects it and places it below the selection", async () => {
    const { app } = await setup();
    await measurePage(app, 1200);
    const payload = await copied(app, FIRST_NAME);
    select(app, FIRST_NAME);

    expect(GridCompOperator.pasteFromPayload(app.editorState(), payload)).toBe(true);

    expect(uiNames(app)).toEqual([CONTAINER_NAME, FIRST_NAME, SECOND_NAME, "text3"]);
    expect(Array.from(app.editorState().selectedCompNames)).toEqual(["text3"]);
    // base is the selected comp's x (3) and the bottom of the selection (2 + 5); the same grid keeps the size
    expect(pastedLayout(app)).toMatchObject({ x: 3, y: 7, w: 6, h: 5, isDragging: true });
    const pastedItem: any = Object.values(pageContainer(app).children.items.children).find(
      (item: any) => item.children.name.getView() === "text3"
    );
    expect(pastedItem.children.comp.children.text.getView().value).toBe("first");
    // the original stays where it was
    expect(pageLayout(app)[FIRST_ID]).toMatchObject({ x: 3, y: 2 });
  });

  slowIt("pastes below the whole layout when nothing is selected", async () => {
    const { app } = await setup();
    await measurePage(app, 1200);
    const payload = await copied(app, FIRST_NAME);
    select(app);

    expect(GridCompOperator.pasteFromPayload(app.editorState(), payload)).toBe(true);

    // the container item (y 20, h 10) is the lowest one
    expect(pastedLayout(app)).toMatchObject({ x: 0, y: 30 });
  });

  slowIt("pastes several comps with their relative positions", async () => {
    const { app } = await setup();
    await measurePage(app, 1200);
    const payload = await copied(app, FIRST_NAME, SECOND_NAME);
    select(app);

    expect(GridCompOperator.pasteFromPayload(app.editorState(), payload)).toBe(true);

    expect(uiNames(app)).toEqual([CONTAINER_NAME, FIRST_NAME, SECOND_NAME, "text3", "text4"]);
    const pasted = Object.values(pageLayout(app)).filter((item: any) => item.isDragging) as any[];
    expect(pasted.map((item) => [item.x, item.y]).sort()).toEqual([
      [0, 30],
      [6, 35],
    ]);
    expect(app.editorState().selectedCompNames.size).toBe(2);
  });

  describe("a copied container", () => {
    slowIt("is pasted as a new container with the children of the copy", async () => {
      const { app } = await setup();
      await measurePage(app, 1200);
      const payload = await copied(app, CONTAINER_NAME);
      select(app);

      expect(GridCompOperator.pasteFromPayload(app.editorState(), payload)).toBe(true);

      const containers = Object.values(pageContainer(app).children.items.children).filter(
        (item: any) => item.children.compType.getView() === "container"
      ) as any[];
      expect(containers.map((item) => item.children.name.getView()).sort()).toEqual([CONTAINER_NAME, "container2"]);
      const pasted = containers.find((item) => item.children.name.getView() === "container2");
      const innerTexts = Object.values(pasted.children.comp.realSimpleContainer().children.items.children).map(
        (inner: any) => inner.children.comp.children.text.getView().value
      );
      expect(innerTexts).toEqual(["inner"]);
    });

    // COV-DEF-502: the children of a pasted container keep the names the copy generated, so pasting the same copy twice
    // (or into an app that already uses the name) creates two comps with one name (plans/coverage-defects.md)
    describe("pasted twice", () => {
      let app: MountedAppRoot;
      let innerNamesPerContainer: string[][];
      const containersOf = () =>
        Object.values(pageContainer(app).children.items.children).filter(
          (item: any) => item.children.compType.getView() === "container"
        ) as any[];

      beforeEach(async () => {
        ({ app } = await setup());
        await measurePage(app, 1200);
        const payload = await copied(app, CONTAINER_NAME);
        select(app);
        GridCompOperator.pasteFromPayload(app.editorState(), payload);
        select(app);
        GridCompOperator.pasteFromPayload(app.editorState(), payload);
        innerNamesPerContainer = containersOf().map((item) => namesIn(item.children.comp.realSimpleContainer()));
      }, TEST_TIMEOUT_MS);

      it("creates two more containers that each hold one named child (precondition)", () => {
        const containers = namesIn(pageContainer(app)).filter((name) => name.startsWith("container"));
        expect(containers).toEqual([CONTAINER_NAME, "container2", "container3"]);
        expect(innerNamesPerContainer.map((names) => names.length)).toEqual([1, 1, 1]);
        expect(innerNamesPerContainer.flat().every((name) => typeof name === "string" && name.length > 0)).toBe(true);
      });

      it.failing("COV-DEF-502 gives every comp inside the pasted containers its own name", () => {
        const names = innerNamesPerContainer.flat();
        console.log(`[gridCompOperator] inner names after two pastes: ${names.join(",")}`);
        expect(new Set(names).size).toBe(names.length);
      });
    });
  });

  slowIt("remaps the keys of a flat container payload that comes from another app", async () => {
    const { app } = await setup();
    await measurePage(app, 1200);
    const foreign: Payload = {
      type: CLIPBOARD_TYPE,
      version: 1,
      timestamp: 1,
      hookItems: [],
      sourcePositionParams: { ...DEFAULT_POSITION_PARAMS, containerWidth: 1200 },
      gridItems: [
        {
          compType: "container",
          name: "foreign",
          isContainer: true,
          layout: layoutOf("x", 0, 0, 12, 10),
          comp: {
            items: {
              k1: { compType: "text", name: "text1", comp: { text: "deep" } },
              k2: { compType: "container", name: "x", comp: { items: { n1: { compType: "text", name: "text2", comp: { text: "nested" } } }, layout: { n1: layoutOf("n1", 0, 0) } } },
              k3: { comp: { text: "nameless" } },
              k4: null,
            },
            layout: { k1: layoutOf("k1", 0, 0), k2: layoutOf("k2", 6, 0), orphan: layoutOf("orphan", 0, 5) },
          },
        },
      ],
    };
    select(app);

    // the remapped value is observed where the operator hands it to the page's item map
    const addAction = jest.spyOn(pageContainer(app).children.items, "addAction");
    registerRestorer(() => addAction.mockRestore());

    expect(GridCompOperator.pasteFromPayload(app.editorState(), foreign as any)).toBe(true);

    expect(addAction).toHaveBeenCalledTimes(1);
    const handed = addAction.mock.calls[0][1] as { compType: string; name: string; comp: any };
    expect(handed.compType).toBe("container");
    expect(handed.name).toBe("container2");
    const newItems = handed.comp.items as Record<string, any>;
    const newKeys = Object.keys(newItems);
    expect(newKeys).toHaveLength(4);
    expect(newKeys).not.toContain("k1");
    expect(newKeys).not.toContain("k2");
    expect(newKeys).not.toContain("k3");
    expect(newKeys).not.toContain("k4");
    // keys are random: each child is found by its content
    const entries = Object.entries(newItems);
    const keyOf = (match: (item: any) => boolean) => entries.find(([, item]) => match(item))?.[0] as string;
    const deepKey = keyOf((item) => item?.comp?.text === "deep");
    const containerKey = keyOf((item) => item?.compType === "container");
    const namelessKey = keyOf((item) => item?.comp?.text === "nameless");
    const nullKey = keyOf((item) => item?.comp === undefined && item?.compType === undefined);
    expect(new Set([deepKey, containerKey, namelessKey, nullKey]).size).toBe(4);
    // names are generated per comp type; a child without a type gets a random key as its name
    expect(newItems[deepKey]).toMatchObject({ compType: "text", comp: { text: "deep" } });
    expect(newItems[deepKey].name).toMatch(/^text\d+$/);
    expect(newItems[deepKey].name).not.toBe("text1");
    expect(newItems[namelessKey].name).toMatch(/^[0-9a-f]+$/);
    // a null entry becomes an entry that only has a generated name
    expect(newItems[nullKey].name).toMatch(/^[0-9a-f]+$/);
    // the nested container is remapped too
    const nested = newItems[containerKey].comp;
    expect(Object.keys(nested.items)).not.toContain("n1");
    expect(Object.values(nested.items)[0]).toMatchObject({ compType: "text", comp: { text: "nested" } });
    // the layout follows the new keys; an entry with no matching item keeps its key
    const layout = handed.comp.layout as Record<string, any>;
    expect(Object.keys(layout).sort()).toEqual([deepKey, containerKey, "orphan"].sort());
    expect(Object.entries(layout).every(([key, value]) => value.i === key)).toBe(true);
    expect(layout[containerKey]).toMatchObject({ x: 6, y: 0, w: 6, h: 5 });
  });

  slowIt("leaves a container payload without items as it is", async () => {
    const { app } = await setup();
    await measurePage(app, 1200);
    const foreign: Payload = {
      type: CLIPBOARD_TYPE,
      version: 1,
      timestamp: 1,
      hookItems: [],
      sourcePositionParams: { ...DEFAULT_POSITION_PARAMS, containerWidth: 1200 },
      gridItems: [
        { compType: "container", name: "foreign", isContainer: true, layout: layoutOf("x", 0, 0, 12, 10), comp: { showHeader: false } },
        { compType: "container", name: "foreign2", isContainer: true, layout: layoutOf("y", 0, 0, 12, 10), comp: { items: "not an object" } },
        { compType: "container", name: "foreign3", isContainer: true, layout: layoutOf("z", 0, 0, 12, 10), comp: null },
      ],
    };
    select(app);

    expect(GridCompOperator.pasteFromPayload(app.editorState(), foreign as any)).toBe(true);

    expect(uiNames(app)).toEqual(["container1", "container2", "container3", "container4", "text1", "text2"]);
  });

  slowIt("answers not supported when the app layout has no grid", async () => {
    const { app } = await setup();
    const payload = await copied(app, FIRST_NAME);
    withoutUiComp(app);

    expect(GridCompOperator.pasteFromPayload(app.editorState(), payload)).toBe(false);

    expect(mockMessage.info).toHaveBeenCalledWith(trans("gridCompOperator.notSupport"));
  });

  slowIt("warns when no container can take the paste", async () => {
    const { app } = await setup();
    const payload = await copied(app, FIRST_NAME);
    const spy = jest.spyOn(app.editorState(), "selectedContainer").mockReturnValue(undefined);
    registerRestorer(() => spy.mockRestore());

    expect(GridCompOperator.pasteFromPayload(app.editorState(), payload)).toBe(false);

    expect(mockMessage.warning).toHaveBeenCalledWith(trans("gridCompOperator.noContainerSelected"));
  });

  slowIt("converts the size from a wider source grid to the page grid", async () => {
    const { app } = await setup();
    await measurePage(app, 1200);
    const payload = await copied(app, FIRST_NAME);
    select(app);
    // 24 columns of 100 px: the 6 columns of the copy are 600 px, which are 12 columns of the 50 px grid of the page
    const wide = { ...DEFAULT_POSITION_PARAMS, containerWidth: 2400 };

    expect(GridCompOperator.pasteFromPayload(app.editorState(), { ...payload, sourcePositionParams: wide } as any)).toBe(true);

    expect(pastedLayout(app)).toMatchObject({ w: 12, h: 5 });
  });

  describe("a payload without source grid parameters", () => {
    let app: MountedAppRoot;
    let pastedWidth: number;
    let copiedWidth: number;

    beforeEach(async () => {
      ({ app } = await setup());
      await measurePage(app, 1200);
      const full = await copied(app, FIRST_NAME);
      const { sourcePositionParams, ...payload } = full;
      expect(sourcePositionParams).toBeDefined();
      copiedWidth = (full as Payload).gridItems[0].layout.w;
      select(app);
      GridCompOperator.pasteFromPayload(app.editorState(), payload as any);
      pastedWidth = pastedLayout(app).w;
    }, TEST_TIMEOUT_MS);

    it("is pasted (precondition: the paste succeeds, selects the new comp and places it below the page)", () => {
      expect(Array.from(app.editorState().selectedCompNames)).toEqual(["text3"]);
      expect(pastedLayout(app)).toMatchObject({ x: 0, y: 30 });
      expect(copiedWidth).toBe(6);
      expect(pastedWidth).toBeGreaterThan(0);
    });

    // COV-DEF-503: without parameters the source is the unmeasured default grid; `switchLayoutWH` then converts the width
    // through a column width of 0 and the pasted comp gets 1 column, while `convertDroppingSize` keeps the width for an
    // unmeasured source (plans/coverage-defects.md)
    it.failing("COV-DEF-503 keeps the width of the copied comp", () => {
      console.log(`[gridCompOperator] width without source params: ${pastedWidth}`);
      expect(pastedWidth).toBe(6);
    });
  });
});

describe("GridCompOperator.deleteComp", () => {
  let confirm: jest.SpyInstance;
  beforeEach(() => {
    confirm = jest.spyOn(CustomModal, "confirm").mockReturnValue({} as any);
    registerRestorer(() => confirm.mockRestore());
  });

  slowIt("returns false and asks nothing when no comp is given", async () => {
    const { app } = await setup();
    expect(GridCompOperator.deleteComp(app.editorState(), {})).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    expect(mockMessage.info).not.toHaveBeenCalled();
  });

  slowIt("deletes a single comp at once, clears the selection and tells the user", async () => {
    const { app } = await setup();
    const comps = select(app, FIRST_NAME);

    let result: boolean | undefined;
    await act(async () => {
      result = GridCompOperator.deleteComp(app.editorState(), comps);
    });

    expect(result).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    app.flush();
    expect(uiNames(app)).toEqual([CONTAINER_NAME, SECOND_NAME]);
    expect(app.editorState().selectedCompNames.size).toBe(0);
    expect(mockMessage.info).toHaveBeenCalledWith(trans("gridCompOperator.deleteCompsSuccess", { undoKey }));
  });

  slowIt("asks for confirmation before it deletes several comps and deletes nothing until confirmed", async () => {
    const { app } = await setup();
    const comps = select(app, FIRST_NAME, SECOND_NAME);

    expect(GridCompOperator.deleteComp(app.editorState(), comps)).toBe(true);

    expect(confirm).toHaveBeenCalledTimes(1);
    const props = confirm.mock.calls[0][0];
    expect(props.title).toBe(trans("gridCompOperator.deleteCompsTitle"));
    expect(props.content).toBe(trans("gridCompOperator.deleteCompsBody", { compNum: 2 }));
    expect(props.confirmBtnType).toBe("delete");
    expect(props.okText).toBe(trans("delete"));
    app.flush();
    expect(uiNames(app)).toEqual([CONTAINER_NAME, FIRST_NAME, SECOND_NAME]);
    expect(mockMessage.info).not.toHaveBeenCalled();

    await act(async () => {
      props.onConfirm();
    });
    app.flush();
    expect(uiNames(app)).toEqual([CONTAINER_NAME]);
    expect(app.editorState().selectedCompNames.size).toBe(0);
    expect(mockMessage.info).toHaveBeenCalledWith(trans("gridCompOperator.deleteCompsSuccess", { undoKey }));
  });

  slowIt("deletes a hook comp that is not the first one through the hooks list", async () => {
    const { app } = await setup();
    const comps = select(app, SECOND_DRAWER_NAME);

    await act(async () => {
      GridCompOperator.deleteComp(app.editorState(), comps);
    });
    app.flush();

    const hookNames = app.editorState().getHooksComp().getView().map((hook: any) => hook.children.name.getView());
    expect(hookNames).toEqual([DRAWER_NAME]);
  });

  describe("the first hook comp", () => {
    let app: MountedAppRoot;

    beforeEach(async () => {
      ({ app } = await setup());
      const comps = select(app, DRAWER_NAME);
      await act(async () => {
        GridCompOperator.deleteComp(app.editorState(), comps);
      });
      app.flush();
    }, TEST_TIMEOUT_MS);

    it("leaves the other hooks alone (precondition)", () => {
      const hooksByKey = Object.values(app.editorState().getHooksComp().children) as any[];
      expect(hooksByKey.map((hook) => hook.children.name.getView())).toContain(SECOND_DRAWER_NAME);
    });

    // COV-DEF-501: doDelete tests `hookIndex > 0`, so the hook at index 0 never takes the hooks-list branch (plans/coverage-defects.md)
    it.failing("COV-DEF-501 is removed from the hooks list like any other hook", () => {
      // the list still orders a hook that is gone, so its view holds a hole
      const hooks = app.editorState().getHooksComp().getView() as any[];
      expect(hooks.filter((hook) => hook === undefined)).toEqual([]);
      expect(hooks.map((hook) => hook.children.name.getView())).toEqual([SECOND_DRAWER_NAME]);
    });
  });
});

describe("GridCompOperator.cutComp", () => {
  slowIt("copies the comp, deletes it and tells the user how to paste or undo", async () => {
    const { clipboard, app } = await setup();
    const comps = select(app, FIRST_NAME);

    await act(async () => {
      await GridCompOperator.cutComp(app.editorState(), comps);
    });
    app.flush();

    expect(written(clipboard).gridItems.map((item) => item.name)).toEqual([FIRST_NAME]);
    expect(uiNames(app)).toEqual([CONTAINER_NAME, SECOND_NAME]);
    expect(mockMessage.info).toHaveBeenCalledWith(trans("gridCompOperator.cutCompsSuccess", { pasteKey, undoKey }));
  });

  slowIt("keeps the comps when the clipboard write fails", async () => {
    const { app } = await setup();
    const comps = select(app, FIRST_NAME);
    const spy = jest.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    registerRestorer(() => spy.mockRestore());

    await act(async () => {
      await GridCompOperator.cutComp(app.editorState(), comps);
    });
    app.flush();

    expect(uiNames(app)).toEqual([CONTAINER_NAME, FIRST_NAME, SECOND_NAME]);
    expect(mockMessage.info).not.toHaveBeenCalled();
  });
});

describe("GridCompOperator.editComp", () => {
  slowIt("opens the module's own application in the edit view", async () => {
    const { app } = await setup({
      ui: {
        items: { m1: { compType: "module", name: MODULE_NAME, comp: { appId: MODULE_APP_ID } } },
        layout: { m1: layoutOf("m1", 0, 0, 12, 10) },
      },
      hooks: [],
    });
    select(app, MODULE_NAME);
    const open = jest.spyOn(window, "open").mockImplementation(() => null);
    registerRestorer(() => open.mockRestore());

    GridCompOperator.editComp(app.editorState());

    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(APPLICATION_VIEW_URL(MODULE_APP_ID, "edit"));
  });
});

describe("GridCompOperator.upgradeCurrentComp", () => {
  const CURRENT_VERSION = "1.0.0";
  const NEXT_VERSION = "2.0.0";
  const PACKAGE = "lowcoder-test-comp";
  const REMOTE_TYPE = (version: string) => `remote#npm#${PACKAGE}@${version}#TestComp`;
  const remoteDsl = (compType: string) => ({
    ui: {
      items: { r1: { compType, name: REMOTE_NAME, comp: {} } },
      layout: { r1: layoutOf("r1", 0, 0) },
    },
    hooks: [],
  });

  async function selectedRemote(compType: string) {
    const { app } = await setup(remoteDsl(compType));
    select(app, REMOTE_NAME);
    return app;
  }

  slowIt("does nothing for a comp that is not remote", async () => {
    const { app } = await setup();
    select(app, FIRST_NAME);

    await GridCompOperator.upgradeCurrentComp(app.editorState());

    expect(mockLatestVersion).not.toHaveBeenCalled();
    expect(mockMessage.error).not.toHaveBeenCalled();
    expect(mockMessage.info).not.toHaveBeenCalled();
  });

  slowIt("reports an error when the latest version cannot be fetched", async () => {
    const app = await selectedRemote(REMOTE_TYPE(CURRENT_VERSION));
    mockLatestVersion.mockResolvedValue(null);

    await GridCompOperator.upgradeCurrentComp(app.editorState());

    expect(mockMessage.error).toHaveBeenCalledWith(trans("comp.getLatestVersionMetaError"));
  });

  slowIt("says no upgrade is needed when the latest version is the installed one", async () => {
    const app = await selectedRemote(REMOTE_TYPE(CURRENT_VERSION));
    mockLatestVersion.mockResolvedValue({ version: CURRENT_VERSION, lowcoder: { comps: { TestComp: {} } } });

    await GridCompOperator.upgradeCurrentComp(app.editorState());

    expect(mockMessage.info).toHaveBeenCalledWith(trans("comp.needNotUpgrade"));
    expect(app.editorState().selectedComps()["r1"].children.compType.getView()).toBe(REMOTE_TYPE(CURRENT_VERSION));
  });

  it.each([
    { label: "has no lowcoder section", latest: { version: NEXT_VERSION } },
    { label: "does not export the comp any more", latest: { version: NEXT_VERSION, lowcoder: { comps: { Other: {} } } } },
  ])("reports an error when the latest version $label", async ({ latest }) => {
    const app = await selectedRemote(REMOTE_TYPE(CURRENT_VERSION));
    mockLatestVersion.mockResolvedValue(latest);

    await GridCompOperator.upgradeCurrentComp(app.editorState());

    expect(mockMessage.error).toHaveBeenCalledWith(trans("comp.compNotFoundInLatestVersion"));
    expect(app.editorState().selectedComps()["r1"].children.compType.getView()).toBe(REMOTE_TYPE(CURRENT_VERSION));
  }, TEST_TIMEOUT_MS);

  slowIt("switches the comp type to the newer version and tells the user", async () => {
    const app = await selectedRemote(REMOTE_TYPE(CURRENT_VERSION));
    mockLatestVersion.mockResolvedValue({ version: NEXT_VERSION, lowcoder: { comps: { TestComp: {} } } });

    await act(async () => {
      await GridCompOperator.upgradeCurrentComp(app.editorState());
    });
    app.flush();

    expect(mockLatestVersion).toHaveBeenCalledWith(expect.objectContaining({ packageName: PACKAGE, packageVersion: CURRENT_VERSION }));
    expect(mockMessage.success).toHaveBeenCalledWith(trans("comp.upgradeSuccess"));
    const item: any = Object.values(app.root().children.ui.getAllCompItems())[0];
    expect(item.children.compType.getView()).toBe(REMOTE_TYPE(NEXT_VERSION));
  });
});
