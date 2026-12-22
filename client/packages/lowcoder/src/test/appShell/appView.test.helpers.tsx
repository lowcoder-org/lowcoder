import { waitFor } from "@testing-library/react";
import { sdkConfig } from "constants/sdkConfig";
import { getGlobalSettings } from "comps/utils/globalSettings";
import { registerRestorer } from "test/teardown.test.helpers";
import { restoreSessionStorage } from "test/appShell/appShell.test.helpers";
import type { RootComp } from "comps/comps/rootComp";
import { loadTestComps } from "test/compHarness.test.helpers";
import { stubElementSizes } from "test/browser.test.helpers";

// Fixtures of the SDK app view (phase 29): an application page and a module with one string input and one output that
// echoes it. Used by the AppView, AppViewInstance and LowcoderAppView tests.

export const APP_ID = "app-sdk-1";
export const INPUT_NAME = "inStr";
export const OUTPUT_NAME = "out1";
export const INPUT_DEFAULT = "default-text";
export const INPUT_GIVEN = "given-text";
export const EVENT_NAME = "ev1";
export const INPUT_COMP_VALUE = "hello-from-app";

/** An application page with one input component showing `INPUT_COMP_VALUE`. */
export const APP_DSL = {
  ui: {
    items: { a1: { compType: "input", comp: { value: INPUT_COMP_VALUE }, name: "input1" } },
    layout: { a1: { i: "a1", x: 0, y: 0, w: 6, h: 5 } },
  },
  hooks: [],
};

/** A module whose output `out1` follows its string input `inStr`. */
export const MODULE_DSL = {
  ui: {
    compType: "module",
    comp: {
      io: {
        inputs: [
          {
            name: INPUT_NAME,
            description: "",
            type: "string",
            defaultValue: { compType: "string", comp: INPUT_DEFAULT },
            test: { compType: "string", comp: "" },
          },
        ],
        outputs: [{ name: OUTPUT_NAME, description: "", value: `{{${INPUT_NAME}.value}}` }],
      },
      methods: [],
      events: { list: [{ name: EVENT_NAME, description: "" }], enableEventTestMessage: false },
      container: { items: {}, layout: {} },
    },
  },
  hooks: [],
};

/** Registers the comps and the element sizes a rendered app needs; both are put back by the shared teardown. */
export function prepareAppRendering() {
  loadTestComps();
  stubElementSizes();
}

/** The values of the outputs of the module of `comp`, by output name. */
export function moduleOutputsOf(comp: RootComp | null): Record<string, unknown> | undefined {
  const layout = comp?.children.ui.getModuleLayoutComp();
  if (!layout) {
    return undefined;
  }
  return Object.fromEntries(layout.children.io.children.outputs.getView().map((o) => {
    const { name, value } = o.getView();
    return [name, value];
  }));
}

/** Waits until `read()` returns something other than undefined/null and returns it. */
export async function eventually<T>(read: () => T | undefined | null): Promise<T> {
  let value: T | undefined | null;
  await waitFor(() => {
    value = read();
    expect(value).not.toBeUndefined();
    expect(value).not.toBeNull();
  });
  return value as T;
}

// ---- SDK instance ---------------------------------------------------------------------------------------------------

export const SDK_BASE_URL = "https://api.example.test";
export const SDK_WEB_URL = "https://web.example.test";
export const SDK_ORG_ID = "org-77";
export const VIEW_URL = (appId: string) => `/api/applications/${appId}/view`;
export const PLUGINS_URL = (appId: string) => `datasources/jsDatasourcePlugins?appId=${appId}`;

/** The answer of `/api/applications/:id/view` for an application. */
export function viewResponse(applicationDSL: unknown, extra: { moduleDSL?: unknown; orgCommonSettings?: unknown } = {}) {
  return {
    data: {
      orgCommonSettings: extra.orgCommonSettings,
      applicationDSL,
      moduleDSL: extra.moduleDSL ?? {},
    },
  };
}

/** The answer of the datasource plugin list of an application. */
export const pluginsResponse = (plugins: unknown[] = []) => ({ data: plugins });

/** The SDK app view writes the SDK config, the global settings and the auth search params: all are put back after the test. */
export function preserveSdkState() {
  const sdkBefore = { ...sdkConfig };
  registerRestorer(() => Object.assign(sdkConfig, sdkBefore));
  const settings = getGlobalSettings() as Record<string, unknown>;
  const settingsBefore = { ...settings };
  registerRestorer(() => {
    Object.keys(settings).forEach((key) => delete settings[key]);
    Object.assign(settings, settingsBefore);
  });
  restoreSessionStorage();
}

export const METHOD_NAME = "method1";
export const METHOD_ARGUMENT = "argument-from-sdk";

/** A module with an input component `input1` (value `INPUT_COMP_VALUE`) and a method that sets that component's value. */
export const MODULE_WITH_METHOD_DSL = {
  ui: {
    compType: "module",
    comp: {
      io: { inputs: [], outputs: [] },
      methods: [
        {
          name: METHOD_NAME,
          params: [{ name: "p1", type: "string", description: "", defaultValue: { compType: "string", comp: "pd" }, test: { compType: "string", comp: "pt" } }],
          action: { compType: "executeComp", comp: { name: "input1", methodName: "setValue", params: [{ compType: "string", comp: "{{p1}}", name: "value" }] } },
        },
      ],
      events: { list: [{ name: EVENT_NAME, description: "" }], enableEventTestMessage: true },
      container: {
        items: { a1: { compType: "input", comp: { value: INPUT_COMP_VALUE }, name: "input1" } },
        layout: { a1: { i: "a1", x: 0, y: 0, w: 6, h: 5 } },
      },
    },
  },
  hooks: [],
};
