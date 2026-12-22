import numbro from "numbro";
import Papa from "papaparse";
import * as uuid from "uuid";
import * as sdk from "index.sdk";
import { Layers } from "constants/Layers";
import { CanvasContainerID } from "constants/domLocators";
import { AppViewInstance } from "appView/AppViewInstance";
import { bootstrapAppAt } from "appView/bootstrapAt";
import { LowcoderAppView } from "appView/LowcoderAppView";
import { CompIDE } from "ide/CompIde";
import { CompPlayground } from "ide/CompPlayground";

// the SDK bundle entry puts the production store into the module list: the singleton of the test store keeps the sagas away
jest.mock("redux/store/store", () => require("test/pageHarness.test.helpers").createSingletonStoreModule());

describe("index.sdk", () => {
  test("exposes the app view, the IDE and the shared constants to SDK users", () => {
    expect(sdk.bootstrapAppAt).toBe(bootstrapAppAt);
    expect(sdk.LowcoderAppView).toBe(LowcoderAppView);
    expect(sdk.AppViewInstance).toBe(AppViewInstance);
    expect(sdk.CompIDE).toBe(CompIDE);
    expect(sdk.CompPlayground).toBe(CompPlayground);
    expect(sdk.Layers).toBe(Layers);
    expect(sdk.CanvasContainerID).toBe(CanvasContainerID);
  });

  test("exposes the styled-components tags next to its named exports, and the antd namespace", () => {
    expect(typeof sdk.styled.div).toBe("function");
    expect(typeof sdk.styled.css).toBe("function");
    expect(sdk.antd.Button).toBeDefined();
    expect(sdk.antd.ConfigProvider).toBeDefined();
    expect(typeof sdk.styledm.default).toBe("function");
  });

  test("exposes the comp base classes and the core primitives that SDK comps build on", () => {
    expect(typeof sdk.RootComp).toBe("function");
    expect(typeof sdk.useCompInstance).toBe("function");
    expect(typeof sdk.MultiBaseComp).toBe("function");
    expect(typeof sdk.loadComps).toBe("function");
  });

  test("puts the libraries that dynamic code uses on the window", () => {
    expect(window.numbro).toBe(numbro);
    expect(window.Papa).toBe(Papa);
    expect(window.uuid).toEqual(uuid);
    for (const name of ["supabase", "kinde", "alasql"] as const) {
      expect(window[name]).toBeDefined();
    }
  });
});
