import { registerRestorer } from "test/teardown.test.helpers";
import { loadComps } from "comps";
import { isHookComp } from "comps/hooks/hookCompTypes";
import { uiCompRegistry } from "comps/uiCompRegistry";
import { AUTOMATOR_COMPONENT_TYPES, AUTOMATOR_COMPONENTS, getAutomatorComponents } from "./index";
import { AutomatorComponentEntry } from "./types";
import {
  ALIGN_HORIZONTAL,
  AUTO_HEIGHT,
  COMMON_STYLE_KEYS,
  CONTAINER_STYLE_KEYS,
  DISABLED,
  HIDDEN,
  IMAGE_STYLE_KEYS,
  INPUT_LIKE_STYLE_KEYS,
  LABEL_OBJECT,
  LABEL_STYLE_KEYS,
  LOADING,
  NAVIGATION_STYLE_KEYS,
  TEXT_HORIZONTAL_ALIGNMENT,
  VERTICAL_ALIGNMENT,
} from "./presets";

const entries = AUTOMATOR_COMPONENTS.map((entry) => [entry.type, entry] as const);

describe("the curated component list", () => {
  it("has one entry per type, in the order of the exported type list", () => {
    expect(AUTOMATOR_COMPONENT_TYPES).toEqual(AUTOMATOR_COMPONENTS.map((entry) => entry.type));
    expect(new Set(AUTOMATOR_COMPONENT_TYPES).size).toBe(AUTOMATOR_COMPONENT_TYPES.length);
    expect(AUTOMATOR_COMPONENT_TYPES).toEqual(expect.arrayContaining(["text", "button", "table", "modal", "container"]));
  });

  it("is handed out as a copy: editing it does not change the shared list", () => {
    const copy = getAutomatorComponents();
    expect(copy).toEqual(AUTOMATOR_COMPONENTS);
    expect(copy).not.toBe(AUTOMATOR_COMPONENTS);
    copy.length = 0;
    expect(getAutomatorComponents()).toHaveLength(AUTOMATOR_COMPONENT_TYPES.length);
  });

  describe("against the production component registry", () => {
    // the registry is module-global: it is filled with the production comps for each of these tests and put back after it
    beforeEach(() => {
      const registryBefore = { ...uiCompRegistry };
      registerRestorer(() => {
        Object.keys(uiCompRegistry).forEach((key) => delete uiCompRegistry[key]);
        Object.assign(uiCompRegistry, registryBefore);
      });
      loadComps();
    });

    it.each(entries)("%s is a registered component or a hook component", (type) => {
      expect(Boolean((uiCompRegistry as Record<string, unknown>)[type]) || isHookComp(type)).toBe(true);
    });

    it.each(entries.filter(([type]) => !isHookComp(type)))("%s is a container exactly when the registry says so", (type, entry) => {
      expect(Boolean(entry.isContainer)).toBe(Boolean((uiCompRegistry as Record<string, any>)[type].isContainer));
    });
  });
});

describe.each(entries)("entry %s", (_type, entry: AutomatorComponentEntry) => {
  it("has a positive default size within the 24 column grid", () => {
    expect(entry.defaultLayout.w).toBeGreaterThan(0);
    expect(entry.defaultLayout.w).toBeLessThanOrEqual(24);
    expect(entry.defaultLayout.h).toBeGreaterThan(0);
  });

  it("carries every required property in its example", () => {
    for (const key of entry.required) {
      expect(entry.example).toHaveProperty(key);
    }
  });

  it("uses only declared properties in its example", () => {
    const declared = new Set([...entry.required, ...(entry.optional ?? []), ...Object.keys(entry.layoutProperties ?? {})]);
    for (const key of Object.keys(entry.example)) {
      expect(declared.has(key)).toBe(true);
    }
  });

  it("describes every style namespace with at least one key and no key twice", () => {
    for (const [namespace, keys] of Object.entries(entry.styleProperties ?? {})) {
      expect(keys.length).toBeGreaterThan(0);
      expect(new Set(keys).size).toBe(keys.length);
      expect(namespace).not.toBe("");
    }
  });
});

// every property that has an enum AND an example value, found in the real list: the cases are not empty by construction
const enumExamples = entries.flatMap(([type, entry]) =>
  Object.entries(entry.layoutProperties ?? {})
    .filter(([key, descriptor]) => descriptor.enum && key in entry.example)
    .map(([key, descriptor]) => [type, key, descriptor.enum as unknown[], entry.example[key]] as const)
);

describe("enum-backed example values", () => {
  it("exist in the curated list, so that the check below has something to check", () => {
    expect(enumExamples.length).toBeGreaterThan(0);
  });

  it.each(enumExamples)("%s.%s: the example value is one of the allowed values", (_type, _key, allowed, value) => {
    expect(allowed).toContain(value);
  });
});

describe("presets", () => {
  it.each([
    ["COMMON_STYLE_KEYS", COMMON_STYLE_KEYS],
    ["CONTAINER_STYLE_KEYS", CONTAINER_STYLE_KEYS],
    ["INPUT_LIKE_STYLE_KEYS", INPUT_LIKE_STYLE_KEYS],
    ["LABEL_STYLE_KEYS", LABEL_STYLE_KEYS],
    ["IMAGE_STYLE_KEYS", IMAGE_STYLE_KEYS],
    ["NAVIGATION_STYLE_KEYS", NAVIGATION_STYLE_KEYS],
  ])("%s lists each style key once", (_name, keys) => {
    expect(keys.length).toBeGreaterThan(0);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("describes the shared layout properties with the values the components accept", () => {
    expect(TEXT_HORIZONTAL_ALIGNMENT.enum).toEqual(["left", "center", "right", "justify"]);
    expect(ALIGN_HORIZONTAL.enum).toEqual(["left", "center", "right"]);
    expect(VERTICAL_ALIGNMENT.enum).toEqual(["flex-start", "center", "flex-end"]);
    expect(AUTO_HEIGHT.enum).toEqual(["auto", "fixed"]);
    expect([HIDDEN.type, DISABLED.type, LOADING.type]).toEqual(["boolean", "boolean", "boolean"]);
    expect(LABEL_OBJECT).toMatchObject({ type: "object", example: { text: "Email", position: "row", align: "left" } });
  });
});
