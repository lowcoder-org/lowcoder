import commonSettingsReducer, { CommonSettingsState } from "./commonSettingsReducer";
import { ReduxActionTypes } from "constants/reduxActionConstants";

const REGISTRY = {
  scope: { type: "global" as const },
  registry: { url: "https://npm.example.com", auth: { type: "bearer" as const, credentials: "REGISTRY-SECRET" } },
};

const fetched = (data: object) => ({
  type: ReduxActionTypes.FETCH_COMMON_SETTING_SUCCESS,
  payload: { success: true, code: 1, message: "", data },
});

const reduce = (state: CommonSettingsState | undefined, action: ReturnType<typeof fetched>) =>
  commonSettingsReducer(state, action as any) as CommonSettingsState;

describe("FETCH_COMMON_SETTING_SUCCESS", () => {
  test("a sanitized member answer after a full admin answer removes the registries", () => {
    const admin = reduce(undefined, fetched({ preloadCSS: "a{}", npmRegistries: [REGISTRY] }));
    expect(admin.settings.npmRegistries).toEqual([REGISTRY]);

    const member = reduce(admin, fetched({ preloadCSS: "b{}" }));

    console.log("[commonSettingsReducer] member settings", JSON.stringify(member.settings));
    expect(member.settings.npmRegistries).toBeUndefined();
    expect(member.settings.preloadCSS).toBe("b{}");
    expect(JSON.stringify(member)).not.toContain("REGISTRY-SECRET");
  });

  test("an answer that carries the registries replaces the stored ones", () => {
    const first = reduce(undefined, fetched({ npmRegistries: [REGISTRY] }));
    const other = { ...REGISTRY, registry: { ...REGISTRY.registry, url: "https://other.example.com" } };

    const second = reduce(first, fetched({ npmRegistries: [other] }));

    expect(second.settings.npmRegistries).toEqual([other]);
  });

  test("settings that the answer does not carry and that are not withheld are kept", () => {
    const first = reduce(undefined, fetched({ preloadCSS: "a{}", preloadJavaScript: "x()" }));

    const second = reduce(first, fetched({ preloadCSS: "b{}" }));

    expect(second.settings.preloadJavaScript).toBe("x()");
  });
});
