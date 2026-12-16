import { calculateFlowCode } from "api/apiUtils";
import { defineSecureRequestSuite } from "api/secureRequest.suite.test.helpers";
import { loadSecureFlowModule, SecureFlowHarness } from "api/secureFlow.test.helpers";

type SupportModule = typeof import("api/supportApi");

defineSecureRequestSuite({
  title: "SupportApi.secureRequest",
  modulePath: "api/supportApi",
  firstTimeoutMs: 10000,
  retryTimeoutMs: 15000,
  acceptsTimeout: false,
  errorLog: "error",
  retryFailureLog: "error",
  logsCancellation: true,
  retryTimerDefectId: "COV-DEF-427",
});

const TICKET = { key: "SUP-1", id: "1", title: "t" };
const OTHER_TICKET = { key: "SUP-2", id: "2", title: "u" };

describe("supportApi functions", () => {
  let harness: SecureFlowHarness<SupportModule>;
  let consoleError: jest.SpyInstance;

  beforeEach(() => {
    consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    harness = loadSecureFlowModule<SupportModule>("api/supportApi");
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const sentBody = (call = 0) => harness.requests[call].config.data;

  describe("searchCustomerTickets", () => {
    it("sends host, organization and user to the get-issues webhook, signed with the flow token", async () => {
      harness.answer({ data: [TICKET] });
      await harness.api.searchCustomerTickets("deployment-1", "org-1", "user-1");
      expect(sentBody()).toMatchObject({
        path: "webhook/support/get-issues",
        data: { hostId: "deployment-1", orgId: "org-1", userId: "user-1" },
        method: "post",
        headers: { "Lowcoder-Token": calculateFlowCode(), "Content-Type": "application/json" },
      });
    });

    it("returns the tickets, without the entries that are marked failed with the text \"false\"", async () => {
      harness.answer({ data: [TICKET, { success: "false" }, { ...OTHER_TICKET, success: true }, { success: false, key: "SUP-3" }] });
      const tickets = await harness.api.searchCustomerTickets("d", "o", "u");
      console.log("[supportApi] tickets", JSON.stringify(tickets));
      expect(tickets).toEqual([TICKET, { ...OTHER_TICKET, success: true }, { success: false, key: "SUP-3" }]);
    });

    it.each([["no body", { data: undefined }], ["no response", undefined], ["a null body", { data: null }]])(
      "gives an empty list for %s",
      async (_name, response) => {
        harness.answer(response);
        await expect(harness.api.searchCustomerTickets("d", "o", "u")).resolves.toEqual([]);
      }
    );

    it("logs and rethrows a failure", async () => {
      const failure = new Error("boom");
      harness.fail(failure);
      await expect(harness.api.searchCustomerTickets("d", "o", "u")).rejects.toBe(failure);
      expect(consoleError).toHaveBeenCalledWith("Error searching Support Tickets: ", failure);
    });
  });

  describe("functions that return the answer only when it holds exactly one entry", () => {
    const CALLS: Array<[string, (api: SupportModule) => Promise<unknown>, string, object]> = [
      ["getTicket", (api) => api.getTicket("SUP-1"), "webhook/support/get-issue", { ticketKey: "SUP-1" }],
      [
        "createTicket",
        (api) => api.createTicket("https://host", "dep-1", "org-1", "Org", "user-1", "sub-1", "Summary", "Description", "stack"),
        "webhook/support/create-ticket",
        {
          domain: "https://host",
          hostId: "dep-1",
          orgId: "org-1",
          orgName: "Org",
          userId: "user-1",
          subscriptionId: "sub-1",
          summary: "Summary",
          description: "Description",
          errors: "stack",
        },
      ],
      [
        "updateTicketDescription",
        (api) => api.updateTicketDescription("SUP-1", "new text"),
        "webhook/support/update-ticket-description",
        { ticketKey: "SUP-1", description: "new text" },
      ],
      ["addComment", (api) => api.addComment("SUP-1", "a comment"), "webhook/support/add-ticket-comment", { ticketKey: "SUP-1", comment: "a comment" }],
    ];

    it.each(CALLS)("%s sends its webhook and payload", async (_name, call, path, data) => {
      harness.answer({ data: [TICKET] });
      await call(harness.api);
      expect(sentBody()).toMatchObject({ path, data, method: "post" });
    });

    it.each(CALLS)("%s returns the answer's entries when there is exactly one", async (_name, call) => {
      harness.answer({ data: [TICKET] });
      await expect(call(harness.api)).resolves.toEqual([TICKET]);
    });

    it.each(CALLS.flatMap(([name, call]) => [[name, call, "none", { data: [] }], [name, call, "two", { data: [TICKET, OTHER_TICKET] }], [name, call, "no body", { data: undefined }], [name, call, "no response", undefined]] as const))(
      "%s returns null for %s",
      async (_name, call, _case, response) => {
        harness.answer(response);
        await expect(call(harness.api)).resolves.toBeNull();
      }
    );

    it.each(CALLS)("%s logs and rethrows a failure", async (_name, call) => {
      const failure = new Error("boom");
      harness.fail(failure);
      await expect(call(harness.api)).rejects.toBe(failure);
      expect(consoleError).toHaveBeenCalledWith("Error getting individual Support Ticket: ", failure);
    });
  });

  describe("uploadAttachment", () => {
    it("sends the base64 part of a data URL, with the file name and type", async () => {
      harness.answer({ data: [TICKET] });
      await expect(harness.api.uploadAttachment("SUP-1", "data:image/png;base64,QUJD", "a.png", "image/png")).resolves.toEqual([TICKET]);
      expect(sentBody()).toMatchObject({
        path: "webhook/support/add-ticket-attachment",
        data: { ticketKey: "SUP-1", attachment: "QUJD", fileName: "a.png", mimeType: "image/png" },
      });
    });

    it("returns null when the answer does not hold exactly one entry", async () => {
      harness.answer({ data: [] });
      await expect(harness.api.uploadAttachment("SUP-1", "data:text/plain;base64,QQ==", "a.txt", "text/plain")).resolves.toBeNull();
    });

    it("logs and rethrows a failure", async () => {
      const failure = new Error("boom");
      harness.fail(failure);
      await expect(harness.api.uploadAttachment("SUP-1", "data:x;base64,QQ==", "a", "x")).rejects.toBe(failure);
      expect(consoleError).toHaveBeenCalledWith("Error getting individual Support Ticket: ", failure);
    });
  });
});
