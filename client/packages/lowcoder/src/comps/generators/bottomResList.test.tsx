import { act } from "@testing-library/react";
import { trans } from "i18n";
import { BottomResTypeEnum } from "types/bottomRes";
import { undoKey } from "util/keyUtils";
import { EMPTY_APP_DSL, mountAppRoot } from "test/compHarness.test.helpers";

const mockSuccess = jest.fn();
jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { success: (...args: unknown[]) => mockSuccess(...args) },
}));

// cold app mounting runs slower under the full suite's load: each test that mounts an app has its own timeout
const TEST_TIMEOUT_MS = 20000;
const slowIt = (name: string, body: (() => Promise<unknown>) | (() => void)) =>
  it(name, body as jest.ProvidesCallback, TEST_TIMEOUT_MS);

type ListKey = "tempStates" | "transformers" | "dataResponders" | "folders";

async function appWithList(key: ListKey, dsl: Record<string, unknown> = {}) {
  const app = await mountAppRoot({ ...(EMPTY_APP_DSL as object), ...dsl } as any);
  const list = () => app.root().children[key] as any;
  /** The extra info (component infos for the history) of every change the root saw. */
  const compInfos: unknown[] = [];
  app.container.addChangeListener((actions: any[] = []) => {
    actions.forEach((action) => {
      if (action?.extraInfo?.compInfos) {
        compInfos.push(...action.extraInfo.compInfos);
      }
    });
  });
  return { app, list, items: () => list().items() as any[], compInfos };
}

describe("bottomResListComp: adding", () => {
  slowIt("adds an item named after the prefix, selects it and reports the new comp for the history", async () => {
    const { app, list, items, compInfos } = await appWithList("tempStates");

    let id = "";
    await act(async () => {
      id = list().add(app.editorState());
    });

    expect(id).toBe("state1");
    expect(items().map((item) => item.name())).toEqual(["state1"]);
    expect(app.editorState().selectedBottomResName).toBe("state1");
    expect(app.editorState().selectedBottomResType).toBe(BottomResTypeEnum.TempState);
    expect(compInfos).toEqual([{ type: "add", compName: "state1", compType: BottomResTypeEnum.TempState }]);
  });

  slowIt("numbers the names after the existing ones", async () => {
    const { app, list, items } = await appWithList("tempStates", { tempStates: [{ name: "state1", value: "" }, { name: "state4", value: "" }] });

    await act(async () => {
      list().add(app.editorState());
    });

    expect(items().map((item) => item.name())).toEqual(["state1", "state4", "state5"]);
  });

  slowIt("a list without a prefix names its items after the resource type", async () => {
    const { app, list } = await appWithList("transformers");
    expect(list().genNewName(app.editorState())).toBe("transformer1");
  });

  slowIt("takes the initial value from a function and uses its id for the selection", async () => {
    const { app, list, items } = await appWithList("folders");

    let id = "";
    await act(async () => {
      id = list().add(app.editorState());
    });

    expect(id).toMatch(/^[0-9a-f]+$/);
    expect(items()).toHaveLength(1);
    expect(items()[0].id()).toBe(id);
    expect(app.editorState().selectedBottomResName).toBe(id);
    expect(app.editorState().selectedBottomResType).toBe(BottomResTypeEnum.Folder);
  });

  slowIt("selects an item of the list by its id", async () => {
    const { app, list } = await appWithList("transformers", { transformers: [{ name: "transformer1", script: "return 1" }] });
    list().select(app.editorState(), "transformer1");
    expect(app.editorState().selectedBottomResName).toBe("transformer1");
    expect(app.editorState().selectedBottomResType).toBe(BottomResTypeEnum.Transformer);
    expect(list().autoSelectAfterCreate()).toBe(true);
  });
});

describe("bottomResListComp: exposing info", () => {
  slowIt("lists the exposing info of each item under its name", async () => {
    const { list } = await appWithList("tempStates", { tempStates: [{ name: "state1", value: "abc" }, { name: "other", value: "" }] });
    const info = list().nameAndExposingInfo();
    expect(Object.keys(info).sort()).toEqual(["other", "state1"]);
    expect(info.state1.propertyValue).toMatchObject({ value: "abc" });
  });

  slowIt("leaves out items that expose nothing", async () => {
    const { list } = await appWithList("folders", { folders: [{ id: "f1", name: "folder1" }] });
    expect(list().items()).toHaveLength(1);
    expect(list().nameAndExposingInfo()).toEqual({});
  });
});

describe("bottomResListComp: copying", () => {
  slowIt("copies an item under a new name with the same content and reports it for the history", async () => {
    const { app, list, items, compInfos } = await appWithList("tempStates", { tempStates: [{ name: "state1", value: "abc" }] });

    await act(async () => {
      list().copy(app.editorState(), "state1");
    });

    expect(items().map((item) => item.name())).toEqual(["state1", "state2"]);
    expect(items()[1].children.value.toJsonValue()).toEqual(items()[0].children.value.toJsonValue());
    expect(compInfos).toEqual([{ type: "add", compName: "state2", compType: BottomResTypeEnum.TempState }]);
    expect(app.editorState().selectedBottomResName).toBe("state2");
  });

  slowIt("copying an id that does not exist changes nothing", async () => {
    const { app, list, items, compInfos } = await appWithList("tempStates", { tempStates: [{ name: "state1", value: "" }] });

    list().copy(app.editorState(), "missing");

    expect(items().map((item) => item.name())).toEqual(["state1"]);
    expect(compInfos).toEqual([]);
    expect(app.editorState().selectedBottomResName).toBe("");
  });

  describe("the selection after a copy", () => {
    // COV-DEF-507: copy selects the new item with the type `DateResponder` whichever list it belongs to, so the bottom panel
    // looks for the copy of a temporary state in the data responders (plans/coverage-defects.md)
    let app: Awaited<ReturnType<typeof appWithList>>["app"];

    beforeEach(async () => {
      const mounted = await appWithList("tempStates", { tempStates: [{ name: "state1", value: "" }] });
      app = mounted.app;
      await act(async () => {
        mounted.list().copy(app.editorState(), "state1");
      });
    }, TEST_TIMEOUT_MS);

    it("selects the copy by its name (precondition)", () => {
      expect(app.editorState().selectedBottomResName).toBe("state2");
    });

    it.failing("COV-DEF-507 selects the copy as a resource of the list it was copied in", () => {
      expect(app.editorState().selectedBottomResType).toBe(BottomResTypeEnum.TempState);
    });
  });
});

describe("bottomResListComp: deleting", () => {
  slowIt("deletes an item by id, reports it for the history and tells the user", async () => {
    const { list, items, compInfos } = await appWithList("tempStates", { tempStates: [{ name: "state1", value: "" }, { name: "state2", value: "" }] });

    await act(async () => {
      list().delete("state1");
    });

    expect(items().map((item) => item.name())).toEqual(["state2"]);
    expect(compInfos).toEqual([{ type: "delete", compName: "state1", compType: BottomResTypeEnum.TempState }]);
    expect(mockSuccess).toHaveBeenCalledWith(trans("query.deleteSuccessMessage", { undoKey }));
  });

  slowIt("deleting an id that does not exist changes nothing and says nothing", async () => {
    const { list, items, compInfos } = await appWithList("tempStates", { tempStates: [{ name: "state1", value: "" }] });

    await act(async () => {
      list().delete("missing");
    });

    expect(items()).toHaveLength(1);
    expect(compInfos).toEqual([]);
    expect(mockSuccess).not.toHaveBeenCalled();
  });
});
