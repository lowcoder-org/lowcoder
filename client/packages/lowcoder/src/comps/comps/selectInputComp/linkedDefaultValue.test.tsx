import "comps";
import { loadComps } from "comps/index-test";
import { getCompContainer } from "comps/utils/useCompInstance";
import { executeQueryAction, routeByNameAction } from "lowcoder-core";
import { RootComp } from "../rootComp";

/**
 * The default value of the radio and select components when the options, the default value or both come from queries
 * that finish later. The `value` state follows `defaultValue` (withLinkedDefaultValue); a query result that was
 * evaluated before the default was applied must not put the old value state back.
 */

const MAP_OPTIONS = {
  optionType: "map",
  mapData: { data: "{{optionsQuery.data}}", mapData: { label: "{{item.id}}", value: "{{item.id}}" } },
};

function appDsl(defaultValue: string) {
  return {
    ui: {
      items: {
        r1: { compType: "radio", name: "radio1", comp: { defaultValue, options: MAP_OPTIONS } },
        s1: { compType: "select", name: "select1", comp: { defaultValue, options: MAP_OPTIONS } },
        t1: { compType: "text", name: "text1", comp: { text: "{{radio1.value}}" } },
        t2: { compType: "text", name: "text2", comp: { text: "{{select1.value}}" } },
      },
    },
    queries: [
      {
        compType: "js", id: "optionsId", name: "optionsQuery", triggerType: "manual",
        comp: { script: "return new Promise(r => setTimeout(() => r([{id: 1}, {id: 8}, {id: 9}]), 30));" },
      },
      {
        compType: "js", id: "defaultId", name: "defaultQuery", triggerType: "manual",
        comp: { script: "return new Promise(r => setTimeout(() => r('8'), 10));" },
      },
    ],
  };
}

type Harness = {
  value: (item: "r1" | "s1") => string;
  shown: (item: "t1" | "t2") => string;
  optionValues: (item: "r1" | "s1") => string[];
  defaultValue: (item: "r1" | "s1") => string;
  run: (query: string) => void;
  setValue: (item: "r1" | "s1", value: string) => void;
};

function withApp(defaultValue: string, test: (h: Harness) => Promise<void>) {
  return new Promise<void>((resolve, reject) => {
    const container = getCompContainer({
      Comp: RootComp,
      initialValue: appDsl(defaultValue),
      reduceContext: { readOnly: false, applicationId: "1", parentApplicationPath: [] } as any,
    });
    if (!container) {
      reject(new Error("no container"));
      return;
    }
    container.init().then(() => {
      const root = () => container.comp as any;
      const item = (i: string) => root().children.ui.getAllCompItems()[i].children.comp;
      const h: Harness = {
        value: (i) => item(i).children.value.getView().value,
        shown: (i) => item(i).children.text.getView().value,
        optionValues: (i) => (item(i).children.options.getView() as any[]).map((o) => o.value),
        defaultValue: (i) => item(i).children.defaultValue.getView().value,
        run: (q) => root().dispatch(routeByNameAction(q, executeQueryAction({}))),
        setValue: (i, v) => item(i).children.value.getView().onChange(v),
      };
      test(h).then(resolve, reject);
    }, reject);
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
  await loadComps();
});

describe.each(["r1", "s1"] as const)("linked default value of %s", (i) => {
  test("a static default is kept when the options arrive later", () =>
    withApp("8", async (h) => {
      expect(h.value(i)).toBe("8");
      h.run("optionsQuery");
      await wait(300);
      expect(h.optionValues(i)).toContain("8");
      expect(h.defaultValue(i)).toBe("8");
      expect(h.value(i)).toBe("8");
      expect(h.shown(i === "r1" ? "t1" : "t2")).toBe("8");
    }));

  test("a default from a query is applied when it arrives before the options", () =>
    withApp("{{defaultQuery.data}}", async (h) => {
      h.run("defaultQuery");
      await wait(100);
      expect(h.value(i)).toBe("8");
      h.run("optionsQuery");
      await wait(200);
      expect(h.optionValues(i)).toContain("8");
      expect(h.value(i)).toBe("8");
    }));

  test("a default from a query is applied when the options come first", () =>
    withApp("{{defaultQuery.data}}", async (h) => {
      h.run("optionsQuery");
      await wait(200);
      expect(h.optionValues(i)).toContain("8");
      h.run("defaultQuery");
      await wait(100);
      expect(h.value(i)).toBe("8");
    }));

  test("a value chosen by the user stays when a later query result arrives", () =>
    withApp("8", async (h) => {
      h.run("optionsQuery");
      await wait(300);
      h.setValue(i, "9");
      await wait(50);
      expect(h.value(i)).toBe("9");
      h.run("optionsQuery");
      await wait(300);
      expect(h.value(i)).toBe("9");
    }));
});
