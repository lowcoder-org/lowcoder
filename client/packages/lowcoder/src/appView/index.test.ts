import * as publicApi from "appView/index";
import { AppViewInstance } from "appView/AppViewInstance";
import { bootstrapAppAt } from "appView/bootstrapAt";
import { LowcoderAppView } from "appView/LowcoderAppView";

// the SDK entry re-exports the three units, and nothing else at run time
describe("appView index", () => {
  test("re-exports the SDK app view units", () => {
    expect(publicApi.bootstrapAppAt).toBe(bootstrapAppAt);
    expect(publicApi.LowcoderAppView).toBe(LowcoderAppView);
    expect(publicApi.AppViewInstance).toBe(AppViewInstance);
    expect(Object.keys(publicApi).sort()).toEqual(["AppViewInstance", "LowcoderAppView", "bootstrapAppAt"]);
  });
});
