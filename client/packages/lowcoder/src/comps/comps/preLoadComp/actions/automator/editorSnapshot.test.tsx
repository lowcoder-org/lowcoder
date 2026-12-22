import { MountedAppRoot } from "test/compHarness.test.helpers";
import { act } from "@testing-library/react";
import { buildEditorSnapshot } from "./editorSnapshot";
import {
  APP_DSL,
  BUTTON_NAME,
  CONTAINER_NAME,
  INNER_NAME,
  mountEditor,
  ROOT_TEXT_NAME,
  spyOnConsole,
} from "../../preLoadFixtures.test.helpers";

const EMPTY_SNAPSHOT = {
  app: {},
  canvas: {},
  selected: null,
  components: [],
  queries: [],
  tempStates: [],
  transformers: [],
};
const LONG_TEXT_LENGTH = 300;
const HINT_TEXT_LIMIT = 120;
const HINT_OBJECT_LIMIT = 200;

const jsQuery = { id: "q1", name: "loadUsers", datasourceId: "#JS_CODE", compType: "js", triggerType: "manual", comp: { script: "return 1" }, onEvent: [], variables: [] };

/** An editor state double for the hint rules: the snapshot only calls these getters, with the data given here. */
function editorWith(components: Array<{ name: string; type: string; data?: unknown }>, overrides: Record<string, unknown> = {}) {
  return {
    getAppSettings: () => ({}),
    uiCompInfoList: () => components,
    getUIComp: () => ({}),
    queryCompInfoList: () => [],
    getTempStateCompInfoList: () => [],
    getTransformerCompInfoList: () => [],
    selectedCompNames: new Set<string>(),
    ...overrides,
  } as any;
}

describe("buildEditorSnapshot", () => {
  it.each([["undefined", undefined], ["null", null]])("returns an empty snapshot for %s", (_label, state) => {
    expect(buildEditorSnapshot(state as any)).toEqual(EMPTY_SNAPSHOT);
  });

  describe("on a real editor", () => {
    let app: MountedAppRoot;

    beforeEach(async () => {
      app = await mountEditor({ ...APP_DSL, queries: [jsQuery] });
    });

    it("describes the app settings and the canvas grid", () => {
      const snapshot = buildEditorSnapshot(app.editorState());
      expect(snapshot.app).toEqual({ title: "", description: "", themeId: "default" });
      expect(snapshot.canvas).toMatchObject({ gridColumns: 24, gridRowHeight: 8 });
      expect(snapshot.canvas).toHaveProperty("gridRowCount");
      expect(snapshot.canvas).toHaveProperty("maxWidth");
    });

    it("follows changes of the settings", () => {
      app.editorState().getAppSettingsComp().children.title.dispatchChangeValueAction("Orders");
      app.editorState().getAppSettingsComp().children.gridColumns.dispatchChangeValueAction("12");
      const snapshot = buildEditorSnapshot(app.editorState());
      expect(snapshot.app.title).toBe("Orders");
      expect(snapshot.canvas.gridColumns).toBe(12);
    });

    it("lists every component of the page, nested ones and the toast hook included, with its type", () => {
      const { components } = buildEditorSnapshot(app.editorState());
      expect(components.map((component) => [component.name, component.type]).sort()).toEqual(
        [
          [ROOT_TEXT_NAME, "text"],
          ["text2", "text"],
          [BUTTON_NAME, "button"],
          [CONTAINER_NAME, "container"],
          [INNER_NAME, "text"],
          ["toast", "toast"],
        ].sort()
      );
    });

    it("gives the components of the page grid their position and size, and the nested ones none", () => {
      const byName = Object.fromEntries(buildEditorSnapshot(app.editorState()).components.map((component) => [component.name, component]));
      expect(byName[ROOT_TEXT_NAME].layout).toEqual({ x: 0, y: 0, w: 6, h: 5 });
      expect(byName[CONTAINER_NAME].layout).toEqual({ x: 0, y: 5, w: 12, h: 20 });
      expect(byName[INNER_NAME].layout).toBeUndefined();
    });

    it("adds the text of a component as a hint and leaves out values that are not hints", () => {
      const byName = Object.fromEntries(buildEditorSnapshot(app.editorState()).components.map((component) => [component.name, component]));
      expect(byName[ROOT_TEXT_NAME].hints).toEqual({ text: "hello" });
      expect(byName[BUTTON_NAME].hints).toMatchObject({ text: "Go" });
      expect(byName[BUTTON_NAME].hints).not.toHaveProperty("type");
    });

    it("lists the queries by name and type, and the temp states and transformers as they are added", async () => {
      expect(buildEditorSnapshot(app.editorState()).queries).toEqual([{ name: "loadUsers", type: "query" }]);
      expect(buildEditorSnapshot(app.editorState()).tempStates).toEqual([]);
      await act(async () => {
        app.root().children.tempStates.add(app.editorState());
      });
      await act(async () => {
        app.root().children.transformers.add(app.editorState());
      });
      const snapshot = buildEditorSnapshot(app.editorState());
      expect(snapshot.tempStates).toEqual([{ name: "state1", type: "tempState" }]);
      expect(snapshot.transformers).toEqual([{ name: "transformer1", type: "transformer" }]);
    });

    it("reports the first selected component, or null when nothing is selected", () => {
      expect(buildEditorSnapshot(app.editorState()).selected).toBeNull();
      app.editorState().setSelectedCompNames(new Set([BUTTON_NAME, ROOT_TEXT_NAME]));
      expect(buildEditorSnapshot(app.editorState()).selected).toBe(BUTTON_NAME);
    });

    it("is JSON-serialisable", () => {
      const snapshot = buildEditorSnapshot(app.editorState());
      expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot);
    });
  });

  describe("hints", () => {
    const hintsOf = (data: unknown) => buildEditorSnapshot(editorWith([{ name: "c", type: "text", data }])).components[0].hints;

    it("keeps only the known hint keys", () => {
      expect(hintsOf({ text: "a", title: "b", label: "c", placeholder: "d", src: "e", value: "f", color: "red", other: 1 })).toEqual({
        text: "a",
        title: "b",
        label: "c",
        placeholder: "d",
        src: "e",
        value: "f",
      });
    });

    it("truncates a long string to 120 characters and an ellipsis, and keeps a string at the limit whole", () => {
      const exact = "x".repeat(HINT_TEXT_LIMIT);
      const long = "y".repeat(LONG_TEXT_LENGTH);
      const hints = hintsOf({ text: long, title: exact }) as any;
      expect(hints.text).toBe("y".repeat(HINT_TEXT_LIMIT) + "…");
      expect(hints.title).toBe(exact);
    });

    it("keeps numbers and booleans", () => {
      expect(hintsOf({ value: 0, open: false })).toEqual({ value: 0, open: false });
    });

    it("copies a small object and leaves out one whose JSON is longer than 200 characters", () => {
      const small = { text: "Email", align: "left" };
      const big = { text: "z".repeat(HINT_OBJECT_LIMIT) };
      expect(hintsOf({ label: small, options: big })).toEqual({ label: small });
    });

    it("keeps an object whose JSON is exactly 200 characters", () => {
      const filler = "z".repeat(HINT_OBJECT_LIMIT - JSON.stringify({ k: "" }).length);
      expect(JSON.stringify({ k: filler })).toHaveLength(HINT_OBJECT_LIMIT);
      expect(hintsOf({ options: { k: filler } })).toEqual({ options: { k: filler } });
    });

    it("drops functions, null, undefined and objects that cannot be serialised", () => {
      const circular: Record<string, unknown> = {};
      circular.self = circular;
      expect(hintsOf({ text: () => "fn", title: null, label: undefined, columns: circular })).toBeUndefined();
    });

    it("has no hints when the component exposes no data or no hint key", () => {
      expect(hintsOf(undefined)).toBeUndefined();
      expect(hintsOf("not an object")).toBeUndefined();
      expect(hintsOf({ other: "x" })).toBeUndefined();
    });
  });

  describe("when the editor state cannot be read", () => {
    beforeEach(() => {
      spyOnConsole("error");
    });

    it("falls back per field instead of throwing", () => {
      const boom = () => {
        throw new Error("unreadable");
      };
      const snapshot = buildEditorSnapshot(
        editorWith([], {
          getAppSettings: boom,
          uiCompInfoList: boom,
          getUIComp: boom,
          queryCompInfoList: boom,
          getTempStateCompInfoList: boom,
          getTransformerCompInfoList: boom,
          selectedCompNames: { [Symbol.iterator]: boom },
        })
      );
      expect(snapshot).toEqual({
        app: {},
        canvas: {},
        selected: null,
        components: [],
        queries: [],
        tempStates: [],
        transformers: [],
      });
    });

    it("keeps the components when only the layout lookup fails", () => {
      const snapshot = buildEditorSnapshot(
        editorWith([{ name: "c", type: "text", data: { text: "t" } }], {
          getUIComp: () => {
            throw new Error("no ui comp");
          },
        })
      );
      expect(snapshot.components).toEqual([{ name: "c", type: "text", hints: { text: "t" } }]);
    });

    it("ignores layout entries whose item has no name, and components that are not in the grid", () => {
      const ui = {
        children: { comp: { children: { layout: { getView: () => ({ a: { x: 1, y: 2, w: 3, h: 4 }, b: { x: 9 } }) }, items: { children: { a: { children: { name: { getView: () => "placed" } } }, b: {} } } } } },
      };
      const snapshot = buildEditorSnapshot(editorWith([{ name: "placed", type: "text" }, { name: "floating", type: "text" }], { getUIComp: () => ui }));
      expect(snapshot.components.find((component) => component.name === "placed")!.layout).toEqual({ x: 1, y: 2, w: 3, h: 4 });
      expect(snapshot.components.find((component) => component.name === "floating")!.layout).toBeUndefined();
    });
  });
});
