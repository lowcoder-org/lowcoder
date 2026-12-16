import AppSnapshotApi from "api/appSnapshotApi";
import { ApiContract, expectContract } from "api/apiContract.test.helpers";

const PAGE = { page: 2, size: 10 };

const CONTRACTS: ApiContract[] = [
  {
    name: "createSnapshot posts the snapshot request",
    call: () => AppSnapshotApi.createSnapshot({ applicationId: "app-1", dsl: {}, context: {} } as any),
    method: "post",
    url: "/application/history-snapshots",
    body: { applicationId: "app-1", dsl: {}, context: {} },
  },
  {
    name: "getSnapshots reads the live snapshots of the app with the paging",
    call: () => AppSnapshotApi.getSnapshots("app-1", PAGE),
    method: "get",
    url: "/application/history-snapshots/app-1",
    params: PAGE,
  },
  {
    name: "getSnapshots with archived=false reads the live snapshots",
    call: () => AppSnapshotApi.getSnapshots("app-1", PAGE, false),
    method: "get",
    url: "/application/history-snapshots/app-1",
    params: PAGE,
  },
  {
    name: "getSnapshots with archived=true reads the archive URL",
    call: () => AppSnapshotApi.getSnapshots("app-1", PAGE, true),
    method: "get",
    url: "/application/history-snapshots/archive/app-1",
    params: PAGE,
  },
  {
    name: "getSnapshotDsl reads one live snapshot",
    call: () => AppSnapshotApi.getSnapshotDsl("app-1", "snap-1"),
    method: "get",
    url: "/application/history-snapshots/app-1/snap-1",
  },
  {
    name: "getSnapshotDsl with archived=true reads the archived snapshot",
    call: () => AppSnapshotApi.getSnapshotDsl("app-1", "snap-1", true),
    method: "get",
    url: "/application/history-snapshots/archive/app-1/snap-1",
  },
];

describe("AppSnapshotApi", () => {
  it.each(CONTRACTS)("$name", async (contract) => {
    await expectContract(contract);
  });
});
