import commonSettingsReducer, { CommonSettingsState, WITHHELD_SETTING_KEYS } from "./commonSettingsReducer";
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

describe("FETCH_COMMON_SETTING_SUCCESS and the settings only an admin is answered with", () => {
  const TEMPLATE_KEY = "PASSWORD_RESET_EMAIL_TEMPLATE";
  const TEMPLATE_UPDATE_KEY = "PASSWORD_RESET_EMAIL_TEMPLATE_updateTime";
  const REGISTRIES_UPDATE_KEY = "npmRegistries_updateTime";
  const TEMPLATE_BODY = "Reset here: {{link}}";
  const UPDATE_TIME = 1700000000000;
  const ADMIN_ANSWER = {
    preloadCSS: "a{}",
    npmRegistries: [REGISTRY],
    [REGISTRIES_UPDATE_KEY]: UPDATE_TIME,
    [TEMPLATE_KEY]: TEMPLATE_BODY,
    [TEMPLATE_UPDATE_KEY]: UPDATE_TIME,
  };

  test("lists the template and the update times of both withheld settings", () => {
    console.log("[commonSettingsReducer] withheld keys", WITHHELD_SETTING_KEYS);
    expect([...WITHHELD_SETTING_KEYS]).toEqual(
      expect.arrayContaining(["npmRegistries", REGISTRIES_UPDATE_KEY, TEMPLATE_KEY, TEMPLATE_UPDATE_KEY])
    );
  });

  test("an admin answer stores every one of them", () => {
    const admin = reduce(undefined, fetched(ADMIN_ANSWER));
    expect(admin.settings).toMatchObject(ADMIN_ANSWER);
  });

  test("a member answer after an admin answer removes the template and the update times", () => {
    const admin = reduce(undefined, fetched(ADMIN_ANSWER));

    const member = reduce(admin, fetched({ preloadCSS: "b{}" }));

    console.log("[commonSettingsReducer] member settings", JSON.stringify(member.settings));
    expect(member.settings.preloadCSS).toBe("b{}");
    WITHHELD_SETTING_KEYS.forEach((key) => expect(member.settings).not.toHaveProperty(key));
    const serialized = JSON.stringify(member);
    expect(serialized).not.toContain(TEMPLATE_BODY);
    expect(serialized).not.toContain("REGISTRY-SECRET");
    expect(serialized).not.toContain(String(UPDATE_TIME));
  });

  test("an answer that carries some of them replaces those and removes the rest", () => {
    const admin = reduce(undefined, fetched(ADMIN_ANSWER));

    const next = reduce(admin, fetched({ [TEMPLATE_KEY]: "New: {{link}}" }));

    expect((next.settings as Record<string, unknown>)[TEMPLATE_KEY]).toBe("New: {{link}}");
    expect(next.settings).not.toHaveProperty(TEMPLATE_UPDATE_KEY);
    expect(next.settings).not.toHaveProperty("npmRegistries");
    expect(next.settings).not.toHaveProperty(REGISTRIES_UPDATE_KEY);
  });

  test("the previous state object is not mutated", () => {
    const admin = reduce(undefined, fetched(ADMIN_ANSWER));
    const snapshot = JSON.stringify(admin);

    reduce(admin, fetched({ preloadCSS: "b{}" }));

    expect(JSON.stringify(admin)).toBe(snapshot);
  });
});
