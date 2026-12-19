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
  /** The `value` the comp stores from the last evaluation: what `validateFormItems` and the inspector read. */
  exposed: (item: "r1" | "s1") => string;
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
        exposed: (i) => item(i).exposingValues.value,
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
      // what the first evaluation stored must already hold the default
      expect(h.exposed(i)).toBe("8");
      h.run("optionsQuery");
      await wait(300);
      expect(h.optionValues(i)).toContain("8");
      expect(h.defaultValue(i)).toBe("8");
      expect(h.value(i)).toBe("8");
      expect(h.exposed(i)).toBe("8");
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
      expect(h.exposed(i)).toBe("8");
    }));

  test("a default from a query is applied when the options come first", () =>
    withApp("{{defaultQuery.data}}", async (h) => {
      h.run("optionsQuery");
      await wait(200);
      expect(h.optionValues(i)).toContain("8");
      h.run("defaultQuery");
      await wait(100);
      expect(h.value(i)).toBe("8");
      expect(h.exposed(i)).toBe("8");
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

/**
 * The values a comp stores from an evaluation (`exposingValues`, read by the form validation and shown by the
 * inspector) must follow a value that is replaced because its default changed. A form with a select, a required input
 * whose default depends on the select and on a query result, and a text that shows the input.
 */
const NAME_SELECT = "selUserType";
const NAME_INPUT = "inpImpleId";
const IMPLE_ID = "deer465";
const STUDENT = "Student";

function formDsl() {
  const options = { optionType: "manual", manual: { manual: [{ value: STUDENT, label: STUDENT }] } };
  const defaultValue = `{{ ${NAME_SELECT}.value === '${STUDENT}' ? implementationQuery.data[0].UniqueImplementationId : '' }}`;
  return {
    ui: {
      items: {
        f1: {
          compType: "form",
          name: "form1",
          comp: {
            container: {
              showHeader: false,
              showFooter: false,
              body: {
                0: {
                  view: {
                    layout: { a: { i: "a", x: 0, y: 0, w: 12, h: 5 }, b: { i: "b", x: 0, y: 5, w: 12, h: 5 } },
                    items: {
                      a: { compType: "select", name: NAME_SELECT, comp: { formDataKey: NAME_SELECT, options } },
                      b: { compType: "input", name: NAME_INPUT, comp: { formDataKey: NAME_INPUT, required: "true", defaultValue } },
                    },
                  },
                },
              },
            },
          },
        },
        shown: { compType: "text", name: "shown", comp: { text: `{{${NAME_INPUT}.value}}` } },
      },
    },
    queries: [
      {
        compType: "js", id: "fillId", name: "fillQuery", triggerType: "manual",
        comp: { script: SET_AFTER_RUN_SCRIPT },
      },
      {
        compType: "js", id: "implementationId", name: "implementationQuery", triggerType: "manual",
        comp: { script: `return new Promise(r => setTimeout(() => r([{UniqueImplementationId: '${IMPLE_ID}'}]), 10));` },
      },
    ],
  };
}

/** The select is set from a JS query right after another query finished, like an event handler that fills fields. */
const SET_AFTER_RUN_SCRIPT = `return (async () => {
  const rows = await implementationQuery.run();
  if (rows.length > 0) { ${NAME_SELECT}.setValue('${STUDENT}'); }
})();`;

function withForm(test: (h: FormHarness) => Promise<void>) {
  return new Promise<void>((resolve, reject) => {
    const container = getCompContainer({
      Comp: RootComp,
      initialValue: formDsl(),
      reduceContext: { readOnly: false, applicationId: "1", parentApplicationPath: [] } as any,
    });
    if (!container) {
      reject(new Error("no container"));
      return;
    }
    container.init().then(() => {
      const root = () => container.comp as any;
      const form = () => root().children.ui.getAllCompItems()["f1"].children.comp;
      const formItem = (name: string) => {
        let found: any;
        form().traverseFormItems((entry: any) => {
          if (entry.children.name.getView() === name) found = entry.children.comp;
          return true;
        });
        return found;
      };
      const h: FormHarness = {
        selectUserType: () => formItem(NAME_SELECT).children.value.getView().onChange(STUDENT),
        run: (q) => root().dispatch(routeByNameAction(q, executeQueryAction({}))),
        inputState: () => formItem(NAME_INPUT).children.value.getView().value,
        inputExposed: () => formItem(NAME_INPUT).exposingValues,
        shown: () => root().children.ui.getAllCompItems()["shown"].children.comp.children.text.getView().value,
        formIsValid: () => form().validateFormItems(),
      };
      test(h).then(resolve, reject);
    }, reject);
  });
}

type FormHarness = {
  selectUserType: () => void;
  run: (query: string) => void;
  inputState: () => string;
  inputExposed: () => { value: string; invalid: boolean };
  shown: () => string;
  formIsValid: () => boolean;
};

describe("exposed values of a field whose default changed", () => {
  test("a default that depends on another field and on a query result is exposed and validates", () =>
    withForm(async (h) => {
      expect(h.inputExposed().invalid).toBe(true);
      expect(h.formIsValid()).toBe(false);

      h.run("implementationQuery");
      await wait(100);
      h.selectUserType();
      await wait(100);

      expect(h.inputState()).toBe(IMPLE_ID);
      expect(h.shown()).toBe(IMPLE_ID);
      expect(h.inputExposed().value).toBe(IMPLE_ID);
      expect(h.inputExposed().invalid).toBe(false);
      expect(h.formIsValid()).toBe(true);
    }));

  test("the same when the select is chosen before the query result arrives", () =>
    withForm(async (h) => {
      h.selectUserType();
      await wait(50);
      h.run("implementationQuery");
      await wait(100);

      expect(h.inputState()).toBe(IMPLE_ID);
      expect(h.inputExposed().value).toBe(IMPLE_ID);
      expect(h.inputExposed().invalid).toBe(false);
      expect(h.formIsValid()).toBe(true);
    }));

  test("the same when a JS query sets the select right after another query finished", () =>
    withForm(async (h) => {
      h.run("fillQuery");
      await wait(200);

      expect(h.inputState()).toBe(IMPLE_ID);
      expect(h.inputExposed().value).toBe(IMPLE_ID);
      expect(h.inputExposed().invalid).toBe(false);
      expect(h.formIsValid()).toBe(true);
    }));
});
