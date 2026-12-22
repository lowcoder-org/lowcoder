import { ReduxActionTypes } from "constants/reduxActionConstants";
import { packageMetaReadyAction, selectNpmPluginVersionAction, setLowcoderCompsLoading } from "redux/reduxActions/npmPluginActions";
import npmPluginReducer, { NPMPluginState } from "./index";

const initial = () => npmPluginReducer(undefined, { type: "@@init" } as any) as NPMPluginState;
const reduce = (state: NPMPluginState, action: object) => npmPluginReducer(state, action as any) as NPMPluginState;
const meta = (versions: string[], latest?: string) =>
  ({ name: "pkg", versions: Object.fromEntries(versions.map((version) => [version, {}])), "dist-tags": latest ? { latest } : undefined }) as any;

test("starts with no packages and nothing loading, and an unknown action returns the same state", () => {
  const state = initial();

  expect(state).toEqual({ packageMeta: {}, packageVersion: {}, loading: { lowcoderComps: false } });
  expect(reduce(state, { type: ReduxActionTypes.FETCH_USER_INIT })).toBe(state);
});

describe("when the meta of a package is ready", () => {
  test("stores the meta and selects the latest dist-tag", () => {
    const next = reduce(initial(), packageMetaReadyAction("pkg", meta(["1.0.0", "2.0.0"], "1.0.0")));

    expect(next.packageMeta.pkg.name).toBe("pkg");
    expect(next.packageVersion).toEqual({ pkg: "1.0.0" });
  });

  test("without a latest tag, selects the version that sorts last", () => {
    const next = reduce(initial(), packageMetaReadyAction("pkg", meta(["1.0.0", "3.0.0", "2.0.0"])));

    expect(next.packageVersion).toEqual({ pkg: "3.0.0" });
  });

  test("without a latest tag and without versions, selects no version", () => {
    const next = reduce(initial(), packageMetaReadyAction("pkg", { name: "pkg" } as any));

    expect(next.packageVersion).toEqual({ pkg: undefined });
  });

  test("keeps the version that the user already chose, and still refreshes the meta", () => {
    const chosen = reduce(initial(), selectNpmPluginVersionAction("pkg", "1.0.0"));

    const next = reduce(chosen, packageMetaReadyAction("pkg", meta(["1.0.0", "2.0.0"], "2.0.0")));

    expect(next.packageVersion).toEqual({ pkg: "1.0.0" });
    expect(Object.keys(next.packageMeta.pkg.versions)).toEqual(["1.0.0", "2.0.0"]);
  });

  test("an empty meta entry gets no version and is stored as it is", () => {
    const next = reduce(initial(), { type: ReduxActionTypes.PACKAGE_META_READY, payload: { gone: undefined } });

    expect(next.packageVersion).toEqual({});
    expect(next.packageMeta).toEqual({ gone: undefined });
  });
});

test("selecting a version adds it next to the other chosen versions", () => {
  const next = reduce(reduce(initial(), selectNpmPluginVersionAction("a", "1.0.0")), selectNpmPluginVersionAction("b", "2.0.0"));

  expect(next.packageVersion).toEqual({ a: "1.0.0", b: "2.0.0" });
});

test("the loading flag of the lowcoder comps follows the action", () => {
  const loading = reduce(initial(), setLowcoderCompsLoading(true));

  expect(loading.loading.lowcoderComps).toBe(true);
  expect(reduce(loading, setLowcoderCompsLoading(false)).loading.lowcoderComps).toBe(false);
});
