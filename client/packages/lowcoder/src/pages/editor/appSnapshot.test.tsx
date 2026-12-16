import "@testing-library/jest-dom";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createTestStore, renderPage } from "test/pageHarness.test.helpers";
import { interceptActions } from "test/editorShell/editorShell.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { AppSnapshot as AppSnapshotEntry } from "constants/applicationConstants";
import { trans } from "i18n";

const mockInternalProps: any[] = [];
const mockRootInstance = jest.fn();
jest.mock("pages/editor/appEditorInternal", () => ({
  AppEditorInternalView: (props: any) => {
    mockInternalProps.push(props);
    return <div data-testid="internal">{JSON.stringify(props.appInfo.dsl)}</div>;
  },
}));
jest.mock("pages/editor/editorSkeletonView", () => ({ __esModule: true, default: () => <div data-testid="skeleton" /> }));
jest.mock("pages/editor/useRootCompInstance", () => ({
  useRootCompInstance: (...args: any[]) => mockRootInstance(...args),
}));

import { AppSnapshot } from "pages/editor/appSnapshot";

const COLD_TEST_TIMEOUT_MS = 20000;
const APP_ID = "app-snap-1";
const PAGE_SIZE = 10;
const ONE_HOUR_MS = 3600000;
const LONG_AGO = new Date(2020, 0, 5, 14, 30).getTime();
const NOW_DSL = { ui: { current: true } };
const LATEST_DSL = { ui: { latest: true } };
const OLD_DSL = { ui: { old: true } };
const USER_NAME = "Current Person";

const snapshot = (id: string, operations: AppSnapshotEntry["context"]["operations"], createTime = LONG_AGO): AppSnapshotEntry => ({
  snapshotId: id,
  context: { operations },
  userId: "u",
  userName: `by-${id}`,
  userAvatar: "",
  createTime,
});

const SNAPSHOTS = [
  snapshot("s-new", [{ compName: "button1", operation: "add" }]),
  snapshot("s-old", [{ compName: "text1", operation: "delete" }]),
];

const dslOf = (id: string) => ({ s: { applicationsDsl: id === "s-new" ? LATEST_DSL : OLD_DSL, moduleDSL: { m: id } } });

type Mount = { snapshots?: AppSnapshotEntry[]; count?: number; fetching?: boolean; noApplication?: boolean; latestDsl?: any };

function mount(opts: Mount = {}) {
  const snapshots = opts.snapshots ?? SNAPSHOTS;
  const { store } = createTestStore({
    preloadedState: {
      ui: {
        users: { user: { username: USER_NAME } },
        application: { currentApplication: opts.noApplication ? undefined : { applicationId: APP_ID } },
        appSnapshot: { appSnapshots: snapshots, appSnapshotCount: opts.count ?? snapshots.length, snapshotsFetching: !!opts.fetching },
      },
    } as any,
    register: true,
  });
  const taken = interceptActions(store, {
    [ReduxActionTypes.FETCH_APP_SNAPSHOTS]: (payload) => payload.onSuccess?.({ count: snapshots.length, list: snapshots }),
    [ReduxActionTypes.FETCH_APP_SNAPSHOT_DSL]: (payload) =>
      payload.onSuccess(dslOf(payload.snapshotId).s),
  });
  const currentAppInfo = { id: APP_ID, dsl: NOW_DSL } as any;
  const view = renderPage(<AppSnapshot currentAppInfo={currentAppInfo} />, { store });
  return { ...view, taken, currentAppInfo };
}

beforeEach(() => {
  stubMatchMedia(false);
  mockInternalProps.length = 0;
  mockRootInstance.mockReset();
  mockRootInstance.mockReturnValue({ comp: null, history: undefined, appId: APP_ID });
});

describe("AppSnapshot", () => {
  it("shows the current content first as a read only app and lists the saved versions next to it", async () => {
    mount();
    expect(await screen.findByText("Add button1", undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText("Delete text1")).toBeInTheDocument();
    expect(screen.getByText("by-s-new")).toBeInTheDocument();
    const props = mockInternalProps.at(-1);
    expect(props.readOnly).toBe(true);
    expect(props.appInfo.dsl).toEqual(NOW_DSL);
    expect(mockRootInstance).toHaveBeenLastCalledWith(expect.objectContaining({ dsl: NOW_DSL }), true, true);
  }, COLD_TEST_TIMEOUT_MS);

  it("asks for the first page of the recent snapshots and the content of the newest one", async () => {
    const view = mount();
    await screen.findByText("Add button1", undefined, { timeout: 5000 });
    const list = view.taken.ofType(ReduxActionTypes.FETCH_APP_SNAPSHOTS)[0];
    expect(list.payload).toMatchObject({ applicationId: APP_ID, page: 1, size: PAGE_SIZE, archived: false });
    const dsl = view.taken.ofType(ReduxActionTypes.FETCH_APP_SNAPSHOT_DSL)[0];
    expect(dsl.payload).toMatchObject({ applicationId: APP_ID, snapshotId: "s-new", archived: false });
  }, COLD_TEST_TIMEOUT_MS);

  it("offers a current version entry only when the app differs from the newest saved version", async () => {
    mount();
    // NOW_DSL differs from the newest saved DSL (LATEST_DSL), so the current version is listed on top
    expect(await screen.findByText(trans("history.currentVersion"), undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText(USER_NAME)).toBeInTheDocument();
    expect(screen.getByText(trans("history.justNow"))).toBeInTheDocument();
    expect(screen.queryByText(/\(Current\)/)).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("marks the newest saved version as current when the app equals it", async () => {
    const { store } = createTestStore({
      preloadedState: { ui: { application: { currentApplication: { applicationId: APP_ID } }, appSnapshot: { appSnapshots: SNAPSHOTS, appSnapshotCount: 2 } } } as any,
      register: true,
    });
    interceptActions(store, {
      [ReduxActionTypes.FETCH_APP_SNAPSHOTS]: (p) => p.onSuccess?.({ count: 2, list: SNAPSHOTS }),
      [ReduxActionTypes.FETCH_APP_SNAPSHOT_DSL]: (p) => p.onSuccess({ applicationsDsl: NOW_DSL, moduleDSL: {} }),
    });
    renderPage(<AppSnapshot currentAppInfo={{ id: APP_ID, dsl: NOW_DSL } as any} />, { store });
    expect(await screen.findByText(`${trans("history.currentVersionWithBracket")}Add button1`.trim(), undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByText(trans("history.currentVersion"))).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("opens a saved version in the read only editor and goes back to the current content", async () => {
    const user = setupUser();
    const view = mount();
    await user.click(await screen.findByText("Delete text1", undefined, { timeout: 5000 }));
    await waitFor(() => expect(mockInternalProps.at(-1).appInfo.dsl).toEqual(OLD_DSL));
    expect(mockInternalProps.at(-1).appInfo.moduleDsl).toEqual({ m: "s-old" });
    expect(view.store.getState().ui.appSnapshot.selectedSnapshotId).toBe("s-old");
    await user.click(screen.getByText(trans("history.currentVersion")));
    await waitFor(() => expect(mockInternalProps.at(-1).appInfo).toBe(view.currentAppInfo));
    expect(view.store.getState().ui.appSnapshot.selectedSnapshotId).toBe("");
  }, COLD_TEST_TIMEOUT_MS);

  it("does not load the same version twice when it is clicked again", async () => {
    const user = setupUser();
    const view = mount();
    await user.click(await screen.findByText("Delete text1", undefined, { timeout: 5000 }));
    const loads = () => view.taken.ofType(ReduxActionTypes.FETCH_APP_SNAPSHOT_DSL).filter((a) => a.payload.snapshotId === "s-old").length;
    expect(loads()).toBe(1);
    await user.click(screen.getByText("Delete text1"));
    expect(loads()).toBe(1);
  }, COLD_TEST_TIMEOUT_MS);

  it("asks for the archived snapshots when the archive tab is opened", async () => {
    const user = setupUser();
    const view = mount();
    await screen.findByText("Add button1", undefined, { timeout: 5000 });
    await user.click(screen.getByText("Archive"));
    await waitFor(() => {
      const lists = view.taken.ofType(ReduxActionTypes.FETCH_APP_SNAPSHOTS);
      expect(lists.at(-1)?.payload.archived).toBe(true);
    });
    const dsl = view.taken.ofType(ReduxActionTypes.FETCH_APP_SNAPSHOT_DSL).at(-1);
    expect(dsl?.payload.archived).toBe(true);
  }, COLD_TEST_TIMEOUT_MS);

  it("shows a placeholder while the list is loading and the empty hint when nothing was saved", async () => {
    const loading = mount({ fetching: true });
    expect(await screen.findByText("Recent", undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(document.querySelector(".ant-skeleton")).toBeInTheDocument();
    expect(screen.queryByText(trans("history.emptyHistory"))).not.toBeInTheDocument();
    loading.unmount();
    mount({ snapshots: [] });
    expect(await screen.findByText(trans("history.emptyHistory"), undefined, { timeout: 5000 })).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("without an application it asks for nothing and shows the empty hint", async () => {
    const view = mount({ noApplication: true, snapshots: [] });
    expect(await screen.findByText(trans("history.emptyHistory"), undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(view.taken.ofType(ReduxActionTypes.FETCH_APP_SNAPSHOTS)).toHaveLength(0);
  }, COLD_TEST_TIMEOUT_MS);

  it("describes at most five operations of a version and says that there are more", async () => {
    const many = snapshot("s-many", ["a", "b", "c", "d", "e", "f"].map((n) => ({ compName: n, operation: "add" as const })));
    mount({ snapshots: [many] });
    const title = await screen.findByTitle(/Add a/, undefined, { timeout: 5000 });
    expect(title.textContent).toBe(
      ["a", "b", "c", "d", "e"].map((n) => `Add ${n}`).join(", ") + trans("history.andSoOn")
    );
  }, COLD_TEST_TIMEOUT_MS);

  describe("a version that recovers an older one", () => {
    const RECOVERED_AT = new Date(2021, 2, 3, 4, 5).getTime();
    let title: HTMLElement;

    beforeEach(async () => {
      const mixed = snapshot("s-mixed", [
        { compName: "new1", oldName: "old1", operation: "rename" },
        { compName: "x", operation: "recover", snapshotCreateTime: RECOVERED_AT },
        { compName: "y", operation: "recover" },
        { compName: "z", operation: "layout" },
      ]);
      mount({ snapshots: [mixed] });
      title = await screen.findByTitle(/Rename old1 to new1/, undefined, { timeout: 5000 });
    }, COLD_TEST_TIMEOUT_MS);

    it("describes renames, layout changes and a recovery without a time with the names involved", () => {
      expect(title.textContent).toContain("Rename old1 to new1");
      expect(title.textContent).toContain(trans("history.recoverVersion"));
      expect(title.textContent).toContain("z layout adjustment");
    });

    it("names the recovered version by the time it was created", () => {
      expect(title.textContent).toMatch(/Recover .+ version/);
    });

    // COV-DEF-334: the history time format puts the plain word "at" into a dayjs format, which reads it as am/pm + t (plans/coverage-defects.md)
    it.failing("COV-DEF-334: the recovered version is named with a readable time", () => {
      expect(title.textContent).not.toContain("amt");
      expect(title.textContent).toContain("04:05");
    });
  });

  it("shows the time of a recent version relative and of an old one as a date", async () => {
    const recent = snapshot("s-recent", [{ compName: "r", operation: "add" }], Date.now() - ONE_HOUR_MS / 2);
    mount({ snapshots: [recent, SNAPSHOTS[1]] });
    await screen.findByText("Add r", undefined, { timeout: 5000 });
    expect(screen.getByText("2020-01-05 14:30")).toBeInTheDocument();
    const recentRow = screen.getByText("by-s-recent").parentElement as HTMLElement;
    expect(within(recentRow).getByText(/ago|minutes|hour/)).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("asks for the page the pagination moves to", async () => {
    const user = setupUser();
    const view = mount({ count: PAGE_SIZE * 3 });
    await screen.findByText("Add button1", undefined, { timeout: 5000 });
    await user.click(screen.getByTitle("2"));
    await waitFor(() => {
      expect(view.taken.ofType(ReduxActionTypes.FETCH_APP_SNAPSHOTS).at(-1)?.payload).toMatchObject({ page: 2, size: PAGE_SIZE });
    });
    // the entry for the current content is only listed on the first page
    expect(screen.queryByText(trans("history.currentVersion"))).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);
});
