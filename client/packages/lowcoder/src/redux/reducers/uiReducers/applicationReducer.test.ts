import { ReduxActionErrorTypes, ReduxActionTypes } from "constants/reduxActionConstants";
import { appMeta } from "redux/reduxTestHarness.test.helpers";
import applicationReducer, { ApplicationReduxState } from "./applicationReducer";

const initial = () => applicationReducer(undefined, { type: "@@init" } as any) as ApplicationReduxState;
const reduce = (state: ApplicationReduxState, type: string, payload?: unknown) =>
  applicationReducer(state, { type, payload } as any) as ApplicationReduxState;
const withState = (overrides: Partial<ApplicationReduxState>): ApplicationReduxState => ({ ...initial(), ...overrides });
const appIds = (list: { applicationId: string }[]) => list.map((app) => app.applicationId);

const HOME_ORG_ID = "org-home";
const homeOrg = (commonSettings: object = {}) => ({ id: HOME_ORG_ID, name: "Home", createdBy: "me", commonSettings }) as any;
const permissionInfo = () =>
  ({
    orgName: "org",
    creatorId: "me",
    permissions: [
      { permissionId: "p1", type: "USER", id: "u1", name: "one", role: "viewer" },
      { permissionId: "p2", type: "USER", id: "u2", name: "two", role: "viewer" },
    ],
    invitationCodes: [],
    publicToAll: false,
    publicToMarketplace: false,
  }) as any;

describe("the initial state and unknown actions", () => {
  test("starts empty and idle", () => {
    expect(initial()).toEqual({
      applicationList: [],
      modules: [],
      recycleList: [],
      marketplace: [],
      loadingStatus: {
        isFetchingHomeData: false,
        fetchHomeDataFinished: false,
        isApplicationCreating: false,
        deletingApplication: false,
        fetchingAppDetail: false,
        applicationPublishing: false,
      },
    });
  });

  test("an action of another slice returns the same state", () => {
    const state = initial();

    expect(reduce(state, ReduxActionTypes.FETCH_USER_INIT)).toBe(state);
  });
});

describe("home data and the lists", () => {
  test("fetching the home data marks the loading, its success stores the organization and finishes, its error only finishes", () => {
    const loading = reduce(initial(), ReduxActionTypes.FETCH_HOME_DATA);
    expect(loading.loadingStatus.isFetchingHomeData).toBe(true);

    const done = reduce(loading, ReduxActionTypes.FETCH_HOME_DATA_SUCCESS, { organization: homeOrg() });
    expect(done.homeOrg?.id).toBe(HOME_ORG_ID);
    expect(done.loadingStatus).toMatchObject({ isFetchingHomeData: false, fetchHomeDataFinished: true });

    const failed = reduce(loading, ReduxActionErrorTypes.FETCH_HOME_DATA_ERROR);
    expect(failed.homeOrg).toBeUndefined();
    expect(failed.loadingStatus).toMatchObject({ isFetchingHomeData: false, fetchHomeDataFinished: true });
  });

  test.each([
    [ReduxActionTypes.FETCH_ALL_APPLICATIONS_SUCCESS, "applicationList"],
    [ReduxActionTypes.FETCH_ALL_MODULES_SUCCESS, "modules"],
    [ReduxActionTypes.FETCH_APPLICATION_RECYCLE_LIST_SUCCESS, "recycleList"],
    [ReduxActionTypes.FETCH_ALL_MARKETPLACE_APPS_SUCCESS, "marketplace"],
  ] as const)("%s replaces only the list %s", (type, key) => {
    const state = withState({ applicationList: [appMeta("l")], modules: [appMeta("m")], recycleList: [appMeta("r")], marketplace: [appMeta("k")] });

    const next = reduce(state, type, [appMeta("new")]);

    expect(appIds(next[key])).toEqual(["new"]);
    const untouched = (["applicationList", "modules", "recycleList", "marketplace"] as const).filter((other) => other !== key);
    untouched.forEach((other) => expect(next[other]).toBe(state[other]));
  });

  test("the server settings are stored as they come", () => {
    expect(reduce(initial(), ReduxActionTypes.FETCH_SERVER_SETTINGS_SUCCESS, { a: "b" }).serverSettings).toEqual({ a: "b" });
  });
});

describe("the settings copy in homeOrg", () => {
  test("a saved setting is merged into the settings of the home organization", () => {
    const state = withState({ homeOrg: homeOrg({ defaultTheme: "dark", keep: 1 }) });

    const next = reduce(state, ReduxActionTypes.SET_COMMON_SETTING_SUCCESS, { defaultTheme: "light" });

    expect(next.homeOrg?.commonSettings).toEqual({ defaultTheme: "light", keep: 1 });
  });

  test("a saved setting with no home organization loaded leaves it unloaded", () => {
    expect(reduce(initial(), ReduxActionTypes.SET_COMMON_SETTING_SUCCESS, { defaultTheme: "light" }).homeOrg).toBeUndefined();
  });

  test("a fetch of the home organization is authoritative for the withheld keys only", () => {
    // literal name of a key the server keeps out of the sanitized answer (commonSettingsReducer.ts WITHHELD_SETTING_KEYS)
    const withheld = "npmRegistries";
    const state = withState({ homeOrg: homeOrg({ [withheld]: "secret", defaultTheme: "dark" }) });

    const sanitized = reduce(state, ReduxActionTypes.FETCH_COMMON_SETTING_SUCCESS, { orgId: HOME_ORG_ID, data: { defaultTheme: "ignored" } });
    const full = reduce(state, ReduxActionTypes.FETCH_COMMON_SETTING_SUCCESS, { orgId: HOME_ORG_ID, data: { [withheld]: "fresh" } });

    expect(sanitized.homeOrg?.commonSettings).toEqual({ defaultTheme: "dark" });
    expect(full.homeOrg?.commonSettings).toEqual({ [withheld]: "fresh", defaultTheme: "dark" });
  });

  test("a fetch of another organization, or with no home organization, returns the same state", () => {
    const state = withState({ homeOrg: homeOrg({ defaultTheme: "dark" }) });

    expect(reduce(state, ReduxActionTypes.FETCH_COMMON_SETTING_SUCCESS, { orgId: "other", data: {} })).toBe(state);
    const unloaded = initial();
    expect(reduce(unloaded, ReduxActionTypes.FETCH_COMMON_SETTING_SUCCESS, { orgId: HOME_ORG_ID, data: {} })).toBe(unloaded);
  });

  test("renaming the home organization changes its name; an empty name, another organization, or none loaded change nothing", () => {
    const state = withState({ homeOrg: homeOrg() });

    expect(reduce(state, ReduxActionTypes.UPDATE_ORG_SUCCESS, { id: HOME_ORG_ID, orgName: "Renamed" }).homeOrg?.name).toBe("Renamed");
    expect(reduce(state, ReduxActionTypes.UPDATE_ORG_SUCCESS, { id: HOME_ORG_ID, orgName: "" }).homeOrg?.name).toBe("Home");
    expect(reduce(state, ReduxActionTypes.UPDATE_ORG_SUCCESS, { id: "other", orgName: "Renamed" }).homeOrg?.name).toBe("Home");
    expect(reduce(initial(), ReduxActionTypes.UPDATE_ORG_SUCCESS, { id: HOME_ORG_ID, orgName: "Renamed" }).homeOrg).toBeUndefined();
  });
});

describe("creating, recycling, restoring and deleting", () => {
  test("creating marks the flag, a creation error clears it", () => {
    const creating = reduce(initial(), ReduxActionTypes.CREATE_APPLICATION_INIT);
    expect(creating.loadingStatus.isApplicationCreating).toBe(true);
    expect(reduce(creating, ReduxActionErrorTypes.CREATE_APPLICATION_ERROR).loadingStatus.isApplicationCreating).toBe(false);
  });

  test("a created application clears the flag and empties the application list (the reducer does not add it, see its TODO)", () => {
    const state = withState({ applicationList: [appMeta("a")], loadingStatus: { ...initial().loadingStatus, isApplicationCreating: true } });

    const next = reduce(state, ReduxActionTypes.CREATE_APPLICATION_SUCCESS, { applicationInfoView: appMeta("new") });

    expect(next.applicationList).toEqual([]);
    expect(next.loadingStatus.isApplicationCreating).toBe(false);
  });

  test("deleting marks the flag; its success removes the application from the recycle bin and clears it; its error only clears it", () => {
    const deleting = reduce(withState({ recycleList: [appMeta("a"), appMeta("b")] }), ReduxActionTypes.DELETE_APPLICATION_INIT);
    expect(deleting.loadingStatus.deletingApplication).toBe(true);

    const done = reduce(deleting, ReduxActionTypes.DELETE_APPLICATION_SUCCESS, { applicationId: "a" });
    expect(appIds(done.recycleList)).toEqual(["b"]);
    expect(done.loadingStatus.deletingApplication).toBe(false);

    const failed = reduce(deleting, ReduxActionErrorTypes.DELETE_APPLICATION_ERROR, new Error("x"));
    expect(appIds(failed.recycleList)).toEqual(["a", "b"]);
    expect(failed.loadingStatus.deletingApplication).toBe(false);
  });

  test("recycling removes the application from the list, restoring removes it from the recycle bin", () => {
    const state = withState({ applicationList: [appMeta("a"), appMeta("b")], recycleList: [appMeta("a"), appMeta("c")] });

    expect(appIds(reduce(state, ReduxActionTypes.RECYCLE_APPLICATION_SUCCESS, { applicationId: "a" }).applicationList)).toEqual(["b"]);
    expect(appIds(reduce(state, ReduxActionTypes.RESTORE_APPLICATION_SUCCESS, { applicationId: "a" }).recycleList)).toEqual(["c"]);
  });
});

describe("renaming and publishing", () => {
  test("a meta update merges into the matching application of the list and into the current application", () => {
    const state = withState({ applicationList: [appMeta("a"), appMeta("b")], currentApplication: appMeta("a") });

    const next = reduce(state, ReduxActionTypes.UPDATE_APPLICATION_META_SUCCESS, { applicationId: "a", name: "Renamed" });

    expect(next.applicationList.map((app) => app.name)).toEqual(["Renamed", "name-b"]);
    expect(next.currentApplication?.name).toBe("Renamed");
  });

  test("a meta update keeps a folder with the same id, and does not invent a current application", () => {
    const state = withState({ applicationList: [{ ...appMeta("a"), folder: true } as any] });

    const next = reduce(state, ReduxActionTypes.UPDATE_APPLICATION_META_SUCCESS, { applicationId: "a", name: "Renamed" });

    expect(next.applicationList[0].name).toBe("name-a");
    expect(next.currentApplication).toBeUndefined();
  });

  test("publishing marks the flag, its success and its error clear it", () => {
    const publishing = reduce(initial(), ReduxActionTypes.PUBLISH_APPLICATION);
    expect(publishing.loadingStatus.applicationPublishing).toBe(true);
    expect(reduce(publishing, ReduxActionTypes.PUBLISH_APPLICATION_SUCCESS).loadingStatus.applicationPublishing).toBe(false);
    expect(reduce(publishing, ReduxActionErrorTypes.PUBLISH_APPLICATION_ERROR).loadingStatus.applicationPublishing).toBe(false);
  });
});

describe("permissions", () => {
  test("a fetch stores a copy of the permission info", () => {
    const info = permissionInfo();

    const next = reduce(initial(), ReduxActionTypes.FETCH_APP_PERMISSIONS_SUCCESS, info);

    expect(next.appPermissionInfo).toEqual(info);
    expect(next.appPermissionInfo).not.toBe(info);
  });

  test("an update changes the role of one permission and leaves the others", () => {
    const next = reduce(withState({ appPermissionInfo: permissionInfo() }), ReduxActionTypes.UPDATE_APP_PERMISSION_SUCCESS, { permissionId: "p2", role: "editor" });

    expect(next.appPermissionInfo?.permissions.map((p) => p.role)).toEqual(["viewer", "editor"]);
  });

  test("a permission info patch merges into the info", () => {
    const next = reduce(withState({ appPermissionInfo: permissionInfo() }), ReduxActionTypes.UPDATE_APP_PERMISSION_INFO, { publicToAll: true });

    expect(next.appPermissionInfo).toMatchObject({ publicToAll: true, orgName: "org" });
  });

  test("a deletion removes one permission", () => {
    const next = reduce(withState({ appPermissionInfo: permissionInfo() }), ReduxActionTypes.DELETE_APP_PERMISSION_SUCCESS, { permissionId: "p1" });

    expect(next.appPermissionInfo?.permissions.map((p) => p.permissionId)).toEqual(["p2"]);
  });

  test.each([
    [ReduxActionTypes.UPDATE_APP_PERMISSION_SUCCESS, { permissionId: "p1", role: "editor" }],
    [ReduxActionTypes.UPDATE_APP_PERMISSION_INFO, { publicToAll: true }],
    [ReduxActionTypes.DELETE_APP_PERMISSION_SUCCESS, { permissionId: "p1" }],
  ])("%s before any permission info was fetched leaves no info", (type, payload) => {
    expect(reduce(initial(), type, payload).appPermissionInfo).toBeUndefined();
  });
});

describe("the detail of one application", () => {
  test("a fetch marks the flag; the editing success stores the info and clears it, without a template id", () => {
    const fetching = reduce(initial(), ReduxActionTypes.FETCH_APPLICATION_DETAIL);
    expect(fetching.loadingStatus.fetchingAppDetail).toBe(true);

    const done = reduce(fetching, ReduxActionTypes.FETCH_APP_EDITING_DETAIL_SUCCESS, { applicationInfoView: appMeta("a"), templateId: "tpl" });

    expect(done.currentApplication?.applicationId).toBe("a");
    expect(done.templateId).toBeUndefined();
    expect(done.loadingStatus.fetchingAppDetail).toBe(false);
  });

  test("the published success stores the info and the template id", () => {
    const done = reduce(initial(), ReduxActionTypes.FETCH_APP_PUBLISH_DETAIL_SUCCESS, { applicationInfoView: appMeta("a"), templateId: "tpl" });

    expect(done.currentApplication?.applicationId).toBe("a");
    expect(done.templateId).toBe("tpl");
  });

  test("a detail error clears the flag and keeps the current application", () => {
    const state = withState({ currentApplication: appMeta("a"), loadingStatus: { ...initial().loadingStatus, fetchingAppDetail: true } });

    const next = reduce(state, ReduxActionErrorTypes.FETCH_APPLICATION_DETAIL_ERROR);

    expect(next.loadingStatus.fetchingAppDetail).toBe(false);
    expect(next.currentApplication?.applicationId).toBe("a");
  });
});
