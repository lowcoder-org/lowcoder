import AuditApi from "api/auditApi";
import { ApiContract, expectContract } from "api/apiContract.test.helpers";

const FILTERS = {
  pageNum: 1,
  pageSize: 20,
  startTime: "2026-01-01",
  endTime: null,
  userId: "u-1",
  eventType: "APPLICATION_CREATE",
  appId: null,
  queryName: null,
};

const CONTRACTS: ApiContract[] = [
  { name: "getEventType", call: () => AuditApi.getEventType(), method: "get", url: "/audit-logs/event-types" },
  {
    name: "searchLogList posts the paging and the filters, nulls included, as the body",
    call: () => AuditApi.searchLogList(FILTERS),
    method: "post",
    url: "/audit-logs/search",
    body: FILTERS,
  },
];

describe("AuditApi", () => {
  it.each(CONTRACTS)("$name", async (contract) => {
    await expectContract(contract);
  });
});
