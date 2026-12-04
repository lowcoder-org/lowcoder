import "comps/queries/queryComp";
import { act, render } from "@testing-library/react";
import React from "react";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { AppTypeEnum } from "constants/applicationConstants";

const mockDispatch = jest.fn();
jest.mock("react-redux", () => ({
  ...jest.requireActual("react-redux"),
  useDispatch: () => mockDispatch,
  useSelector: (selector: any) => selector(),
}));
const mockExternalState = {};
const mockUser = { uiLanguage: "en" };
jest.mock("redux/selectors/configSelectors", () => ({ getExternalEditorState: () => mockExternalState }));
jest.mock("@lowcoder-ee/redux/selectors/applicationSelector", () => ({ isPublicApplication: () => false }));
jest.mock("redux/selectors/usersSelectors", () => ({ getCurrentUser: () => mockUser }));
jest.mock("util/hooks", () => ({ useUserViewMode: () => false }));
jest.mock("pages/editor/editorSkeletonView", () => ({ __esModule: true, default: () => <div data-testid="skeleton" /> }));

const { AppEditorInternalView } = require("pages/editor/appEditorInternal");

const APP_ID = "app-1";
/** The editor holds a change for at most this long before it hands it on (useThrottle of the save hook). */
const THROTTLE_MS = 1000;
/** Long enough for any throttled change to have been handed on, with room to spare. */
const SETTLE_MS = 21_000;
const FIRST_COMP_AT_MS = 300;
const EDIT_AFTER_FIRST_COMP_MS = 200;
const QUICK_EDIT_MS = 100;
const LEAVE_AT_MS = 200;

const DSL0 = { ui: { items: {} } };
const DSL1 = { ui: { items: { button1: {} } } };
const DSL2 = { ui: { items: { button1: {}, button2: {} } } };

function fakeComp(label: string, json: object) {
  return { preloaded: true, toJsonValue: () => json, getView: () => <div data-testid="canvas">{label}</div> };
}
const instance = (comp: any) => (comp ? { comp, history: undefined, appId: APP_ID } : undefined);

const saves = () =>
  mockDispatch.mock.calls
    .map(([action]) => action)
    .filter((action) => action?.type === ReduxActionTypes.UPDATE_APPLICATION)
    .map((action) => JSON.stringify(action.payload.editingApplicationDSL));

interface MountOptions {
  appType?: AppTypeEnum;
  readOnly?: boolean;
  blockEditing?: boolean;
}

function mount(compInstance: any, options: MountOptions = {}) {
  const { appType = AppTypeEnum.Application } = options;
  const appInfo = { id: APP_ID, appType } as any;
  const element = (ci: any, { readOnly = false, blockEditing = false }: MountOptions = {}) => (
    <AppEditorInternalView readOnly={readOnly} blockEditing={blockEditing} appInfo={appInfo} loading={false} compInstance={ci} />
  );
  const view = render(element(compInstance, options));
  /** Renders again with the new comp; the lock flags of the mount stay unless the call names them. */
  const rerender = (ci: any, lock: MountOptions = options) => view.rerender(element(ci, lock));
  const ready = () => Boolean(view.container.querySelector('[data-editor-ready="true"]'));
  return { rerender, ready, unmount: view.unmount };
}

async function at(ms: number, step: () => void = () => {}) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
  await act(async () => step());
}

beforeEach(() => {
  mockDispatch.mockClear();
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

describe("saving the comp of the editor", () => {
  test.each([AppTypeEnum.Application, AppTypeEnum.Module])(
    "an edit made before the first throttled comp is saved (app type %s)",
    async (appType) => {
      const v = mount(undefined, { appType });
      await at(FIRST_COMP_AT_MS, () => v.rerender(instance(fakeComp("C0", DSL0))));
      await at(EDIT_AFTER_FIRST_COMP_MS, () => v.rerender(instance(fakeComp("C1", DSL1))));
      await at(SETTLE_MS);
      console.log("[appEditorInternal] edit before the first throttled comp, app type", appType, "saves", saves());
      expect(saves()).toEqual([JSON.stringify(DSL1)]);
    }
  );

  test("the marker shows as soon as the comp is there", async () => {
    const v = mount(undefined);
    expect(v.ready()).toBe(false);
    await at(FIRST_COMP_AT_MS, () => v.rerender(instance(fakeComp("C0", DSL0))));
    console.log("[appEditorInternal] marker at", FIRST_COMP_AT_MS, "ms:", v.ready());
    expect(v.ready()).toBe(true);
  });

  test("opening the editor sends nothing, with the comp present at once or arriving later", async () => {
    const early = mount(instance(fakeComp("C0", DSL0)));
    await at(SETTLE_MS);
    console.log("[appEditorInternal] comp present at mount, saves", saves());
    expect(saves()).toEqual([]);
    early.unmount();

    const late = mount(undefined);
    await at(FIRST_COMP_AT_MS, () => late.rerender(instance(fakeComp("C0", DSL0))));
    await at(SETTLE_MS);
    console.log("[appEditorInternal] comp arriving later, saves", saves());
    expect(saves()).toEqual([]);
  });

  test("each later change is sent once", async () => {
    const v = mount(instance(fakeComp("C0", DSL0)));
    await at(QUICK_EDIT_MS, () => v.rerender(instance(fakeComp("C1", DSL1))));
    await at(SETTLE_MS);
    console.log("[appEditorInternal] one change, saves", saves());
    expect(saves()).toEqual([JSON.stringify(DSL1)]);
  });

  test("a change made while editing is blocked is not sent when editing is allowed again, a later one is", async () => {
    const v = mount(instance(fakeComp("C0", DSL0)));
    await at(SETTLE_MS);
    await at(QUICK_EDIT_MS, () => v.rerender(instance(fakeComp("C1", DSL1)), { blockEditing: true }));
    await at(SETTLE_MS);
    await at(QUICK_EDIT_MS, () => v.rerender(instance(fakeComp("C1", DSL1)), { blockEditing: false }));
    await at(SETTLE_MS);
    const afterUnlock = saves();
    await at(QUICK_EDIT_MS, () => v.rerender(instance(fakeComp("C2", DSL2)), { blockEditing: false }));
    await at(SETTLE_MS);
    console.log("[appEditorInternal] saves after unlocking", afterUnlock, "after a later edit", saves());
    expect(afterUnlock).toEqual([]);
    expect(saves()).toEqual([JSON.stringify(DSL2)]);
  });

  test("a change made while the editor is read-only is not sent when it stops being read-only", async () => {
    const v = mount(instance(fakeComp("C0", DSL0)), { readOnly: true });
    await at(SETTLE_MS);
    await at(QUICK_EDIT_MS, () => v.rerender(instance(fakeComp("C1", DSL1)), { readOnly: true }));
    await at(SETTLE_MS);
    await at(QUICK_EDIT_MS, () => v.rerender(instance(fakeComp("C1", DSL1)), { readOnly: false }));
    await at(SETTLE_MS);
    expect(saves()).toEqual([]);
  });

  test("a change held by the throttle is sent when the editor is left", async () => {
    const v = mount(instance(fakeComp("C0", DSL0)));
    await at(QUICK_EDIT_MS, () => v.rerender(instance(fakeComp("C1", DSL1))));
    await at(LEAVE_AT_MS - QUICK_EDIT_MS);
    expect(saves()).toEqual([]);
    expect(LEAVE_AT_MS).toBeLessThan(THROTTLE_MS);
    v.unmount();
    console.log("[appEditorInternal] left with a held change, saves", saves());
    expect(saves()).toEqual([JSON.stringify(DSL1)]);
  });

  test("leaving the editor with nothing unsent sends nothing", async () => {
    const v = mount(instance(fakeComp("C0", DSL0)));
    await at(LEAVE_AT_MS);
    v.unmount();
    expect(saves()).toEqual([]);

    const edited = mount(instance(fakeComp("C0", DSL0)));
    await at(QUICK_EDIT_MS, () => edited.rerender(instance(fakeComp("C1", DSL1))));
    await at(SETTLE_MS);
    expect(saves()).toEqual([JSON.stringify(DSL1)]);
    edited.unmount();
    console.log("[appEditorInternal] left after the change was sent, saves", saves());
    expect(saves()).toEqual([JSON.stringify(DSL1)]);
  });

  test.each([
    ["readOnly", { readOnly: true }],
    ["blockEditing", { blockEditing: true }],
  ])("a %s editor sends nothing, also when left", async (_name, options) => {
    const v = mount(instance(fakeComp("C0", DSL0)), options);
    await at(QUICK_EDIT_MS, () => v.rerender(instance(fakeComp("C1", DSL1))));
    await at(SETTLE_MS);
    expect(v.ready()).toBe(false);
    v.unmount();
    console.log("[appEditorInternal]", _name, "saves", saves());
    expect(saves()).toEqual([]);
  });
});
