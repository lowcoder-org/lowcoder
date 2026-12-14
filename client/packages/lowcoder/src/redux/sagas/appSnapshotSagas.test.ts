import { runSaga } from "redux-saga";
import ApplicationApi from "api/applicationApi";
import AppSnapshotApi from "api/appSnapshotApi";
import { recoverAppSnapshotSaga } from "./appSnapshotSagas";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const APPLICATION_ID = "a1";
const SNAPSHOT_ID = "snap-1";
const SNAPSHOT_DSL = { ui: { restored: true } };
const MARKER_ARGUMENT = 1;

describe("recovering a version", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("the restore of a version sends a save marker", async () => {
    jest.spyOn(AppSnapshotApi, "getSnapshotDsl").mockResolvedValue({
      status: 200,
      data: { success: true, data: { applicationsDsl: SNAPSHOT_DSL } },
    } as any);
    jest.spyOn(AppSnapshotApi, "createSnapshot").mockResolvedValue({ status: 200, data: { success: true } } as any);
    // not a success, so the saga does not reload the page
    const update = jest
      .spyOn(ApplicationApi, "updateApplication")
      .mockResolvedValue({ status: 200, data: { success: false, message: "stop here" } } as any);

    await runSaga(
      { dispatch: () => {}, getState: () => ({}) },
      recoverAppSnapshotSaga,
      {
        type: "RECOVER_APP_SNAPSHOT",
        payload: { applicationId: APPLICATION_ID, snapshotId: SNAPSHOT_ID, snapshotCreateTime: "t", isArchivedSnapshot: false },
      } as any
    ).toPromise();

    console.log("[appSnapshotSagas] updateApplication arguments", JSON.stringify(update.mock.calls[0]));
    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0][0]).toEqual({ applicationId: APPLICATION_ID, editingApplicationDSL: SNAPSHOT_DSL });
    expect(update.mock.calls[0][MARKER_ARGUMENT]).toEqual({
      editingDslSession: expect.any(String),
      editingDslSequence: expect.any(Number),
    });
  });
});
