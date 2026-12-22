import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { SubscriptionProductsEnum } from "constants/subscriptionConstants";
import { buildSupportTicketLink } from "constants/routesURL";
import { trans } from "i18n";
import { createTicket, searchCustomerTickets } from "@lowcoder-ee/api/supportApi";
import history from "util/history";
import { stubMatchMedia } from "test/browser.test.helpers";
import { ORG_ID, ORG_NAME, USER_ID, renderAppPageWithActions, signedInUser, userState } from "test/pagesMisc/pagesMisc.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import SupportOverviewDefault, { SupportOverview } from "./supportOverview";

// The support api talks to its own axios instance: the page is tested against the module functions (plan p15 §8 item 10).
jest.mock("@lowcoder-ee/api/supportApi", () => ({
  searchCustomerTickets: jest.fn(),
  createTicket: jest.fn(),
  getTicket: jest.fn(),
}));

// The rich text editor is a third party widget that needs a real browser selection API: a textarea with its props stands in.
jest.mock("react-quill-new", () => ({
  __esModule: true,
  default: (props: { value: string; onChange: (value: string) => void; placeholder?: string }) => (
    <textarea data-testid="rich-editor" value={props.value} placeholder={props.placeholder} onChange={(e) => props.onChange(e.target.value)} />
  ),
}));

let mockSubscriptions: unknown[] = [];
jest.mock("@lowcoder-ee/util/context/SimpleSubscriptionContext", () => ({
  useSimpleSubscriptionContext: () => ({ subscriptions: mockSubscriptions }),
}));

const SUPPORT_TIMEOUT = 20000;
const DEPLOYMENT_ID = "deploy-1";
const SUBSCRIPTION_ID = "sub-77";
const RELOAD_LOCK_MS = 10000;
const DOMAIN = "http://localhost";

const ticket = (key: string, overrides: Record<string, unknown> = {}) => ({
  key,
  title: `Title of ${key}`,
  description: `Description of ${key}`,
  priority: { name: "High", number: "1" },
  assignee: { email: "agent@example.com", avatar: "", active: true, timeZone: "Europe/Berlin" },
  status: { name: "To Do" },
  updated: "2026-03-04T09:05:00",
  ...overrides,
});

const searchMock = searchCustomerTickets as jest.Mock;
const createMock = createTicket as jest.Mock;

beforeEach(() => {
  stubMatchMedia(false);
  mockSubscriptions = [];
  searchMock.mockResolvedValue([ticket("LC-1"), ticket("LC-2", { title: "Printer broken", description: "paper jam", status: { name: "Done" } })]);
  history.replace("/start");
  registerRestorer(() => history.replace("/"));
  const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
  registerRestorer(() => consoleError.mockRestore());
});

function renderOverview() {
  const user = signedInUser();
  return renderAppPageWithActions(<SupportOverview />, {
    preloadedState: userState(user, { ui: { config: { deploymentId: DEPLOYMENT_ID } } } as any),
  });
}

const rowOf = (text: string) => screen.getByText(text).closest("tr") as HTMLElement;

describe("SupportOverview", () => {
  it(
    "is the default export too",
    () => {
      expect(SupportOverviewDefault).toBe(SupportOverview);
    },
    SUPPORT_TIMEOUT
  );

  it(
    "loads the tickets of the user in the organization of the deployment and lists them",
    async () => {
      renderOverview();

      expect(await screen.findByText("Title of LC-1")).toBeInTheDocument();
      expect(screen.getByText("Printer broken")).toBeInTheDocument();
      expect(searchMock).toHaveBeenCalledTimes(1);
      expect(searchMock).toHaveBeenCalledWith(DEPLOYMENT_ID, ORG_ID, USER_ID);
      await waitFor(() => expect(document.title).toBe(trans("support.supportTitle")));
    },
    SUPPORT_TIMEOUT
  );

  it(
    "shows priority, status and the local time of the last update",
    async () => {
      renderOverview();
      await screen.findByText("Title of LC-1");

      const first = rowOf("Title of LC-1");
      expect(within(first).getByText("High")).toBeInTheDocument();
      expect(within(first).getByText("To Do")).toHaveStyle({ color: "red" });
      expect(within(first).getByText("2026-03-04 09:05")).toBeInTheDocument();
      expect(within(rowOf("Printer broken")).getByText("Done")).toHaveStyle({ color: "green" });
    },
    SUPPORT_TIMEOUT
  );

  it.each([
    ["to do", "red"],
    ["In Progress (QA)", "orange"],
    ["DONE", "green"],
    ["Waiting", "#8b8fa3"],
  ])(
    "colors the status %s as %s",
    async (statusName, color) => {
      searchMock.mockResolvedValue([ticket("LC-9", { status: { name: statusName } })]);
      renderOverview();

      expect(await screen.findByText(statusName)).toHaveStyle({ color });
    },
    SUPPORT_TIMEOUT
  );

  describe("an assignee who is not active", () => {
    const statusDot = (rowText: string) =>
      within(rowOf(rowText)).getAllByRole("cell")[2].querySelector("div")?.lastElementChild as HTMLElement;

    beforeEach(() => {
      searchMock.mockResolvedValue([
        ticket("LC-1", { assignee: { email: "away@example.com", avatar: "", active: false, timeZone: "Asia/Tokyo" } }),
        ticket("LC-2", { assignee: { email: "here@example.com", avatar: "", active: true, timeZone: "Europe/Berlin" } }),
      ]);
      renderOverview();
    });

    it(
      "(precondition) shows a status dot for every assignee, green for an active one",
      async () => {
        await screen.findByText("Title of LC-1");
        const dot = statusDot("Title of LC-2");
        expect(dot).toHaveStyle({ backgroundColor: "green" });
        // the inactive assignee has a dot as well: only its color is wrong
        expect(statusDot("Title of LC-1")).toBeInstanceOf(HTMLElement);
      },
      SUPPORT_TIMEOUT
    );

    // COV-DEF-380: `active={assignee.active.toString()}` passes the string "false", which is truthy, so the dot of an inactive assignee is green (plans/coverage-defects.md)
    it.failing(
      "COV-DEF-380 shows a gray status dot for an assignee who is not active",
      async () => {
        await screen.findByText("Title of LC-1");
        const dot = statusDot("Title of LC-1");
        expect(dot).toHaveStyle({ backgroundColor: "gray" });
      },
      SUPPORT_TIMEOUT
    );
  });

  it(
    "opens the ticket page from the details button",
    async () => {
      const user = setupUser();
      renderOverview();
      await screen.findByText("Title of LC-1");

      await user.click(within(rowOf("Title of LC-1")).getByRole("button", { name: trans("support.details") }));

      expect(history.location.pathname).toBe(buildSupportTicketLink("LC-1"));
    },
    SUPPORT_TIMEOUT
  );

  it(
    "filters the tickets by title or description, ignoring case and outer blanks",
    async () => {
      const user = setupUser();
      renderOverview();
      await screen.findByText("Title of LC-1");
      const search = screen.getByPlaceholderText(trans("search"));

      await user.type(search, "PAPER");
      expect(screen.queryByText("Title of LC-1")).toBeNull();
      expect(screen.getByText("Printer broken")).toBeInTheDocument();

      await user.clear(search);
      await user.type(search, " title of lc-1 ");
      expect(screen.getByText("Title of LC-1")).toBeInTheDocument();
      expect(screen.queryByText("Printer broken")).toBeNull();

      await user.clear(search);
      expect(screen.getByText("Printer broken")).toBeInTheDocument();
    },
    SUPPORT_TIMEOUT
  );

  it(
    "sorts by title when the column header is clicked",
    async () => {
      const user = setupUser();
      renderOverview();
      await screen.findByText("Title of LC-1");
      const titles = () => Array.from(document.querySelectorAll("tbody tr.ant-table-row")).map((row) => row.querySelector("td")?.textContent);
      expect(titles()).toEqual(["Title of LC-1", "Printer broken"]);

      await user.click(screen.getByText(trans("support.ticketTitle"), { selector: ".ant-table-column-title" }));

      expect(titles()).toEqual(["Printer broken", "Title of LC-1"]);
    },
    SUPPORT_TIMEOUT
  );

  it(
    "shows an error when the tickets cannot be loaded",
    async () => {
      searchMock.mockRejectedValue(new Error("network"));
      renderOverview();

      expect(await screen.findByText("Error: Failed to fetch support tickets.")).toBeInTheDocument();
    },
    SUPPORT_TIMEOUT
  );

  describe("reload", () => {
    it(
      "reloads the tickets but not twice within ten seconds",
      async () => {
        jest.useFakeTimers({ advanceTimers: true });
        registerRestorer(() => jest.useRealTimers());
        const user = setupUser({ fakeTimers: true });
        renderOverview();
        await screen.findByText("Title of LC-1");
        expect(searchMock).toHaveBeenCalledTimes(1);
        const reload = screen.getByRole("button", { name: trans("support.reloadTickets") });

        await user.click(reload);
        await waitFor(() => expect(searchMock).toHaveBeenCalledTimes(2));
        await user.click(reload);
        expect(searchMock).toHaveBeenCalledTimes(2);

        act(() => {
          jest.advanceTimersByTime(RELOAD_LOCK_MS);
        });
        await user.click(reload);
        await waitFor(() => expect(searchMock).toHaveBeenCalledTimes(3));
      },
      SUPPORT_TIMEOUT
    );
  });

  describe("new ticket", () => {
    async function openForm(user: ReturnType<typeof setupUser>) {
      await screen.findByText("Title of LC-1");
      await user.click(screen.getByRole("button", { name: trans("support.newSupportTicket") }));
      return screen.findByPlaceholderText(trans("support.createTicketTitlePlaceholder"));
    }
    const submit = () => screen.getByRole("button", { name: trans("support.createTicketSubmit") });

    it(
      "keeps submit disabled until a summary is typed",
      async () => {
        const user = setupUser();
        renderOverview();
        const summary = await openForm(user);
        expect(submit()).toBeDisabled();

        await user.type(summary, "Printer on fire");

        expect(submit()).toBeEnabled();
      },
      SUPPORT_TIMEOUT
    );

    it(
      "creates the ticket with the context of the page, the active support subscription and the captured errors, then reloads",
      async () => {
        mockSubscriptions = [
          { id: "inactive-sub", product: SubscriptionProductsEnum.SUPPORT, status: "canceled" },
          { id: SUBSCRIPTION_ID, product: SubscriptionProductsEnum.SUPPORT, status: "active" },
          { id: "other-product", product: SubscriptionProductsEnum.AIROBOT, status: "active" },
        ];
        createMock.mockResolvedValue([{ key: "LC-3" }]);
        const user = setupUser();
        renderOverview();
        act(() => {
          window.dispatchEvent(new ErrorEvent("error", { message: "boom", filename: "app.js", lineno: 3, colno: 7, error: new Error("boom") }));
        });
        const summary = await openForm(user);
        await user.type(summary, "Printer on fire");
        fireEvent.change(await screen.findByTestId("rich-editor"), { target: { value: "<p>details</p>" } });

        await user.click(submit());

        await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
        const args = createMock.mock.calls[0];
        expect(args.slice(0, 8)).toEqual([DOMAIN, DEPLOYMENT_ID, ORG_ID, ORG_NAME, USER_ID, SUBSCRIPTION_ID, "Printer on fire", "<p>details</p>"]);
        expect(args[8]).toMatch(/^Error: boom at app\.js:3:7, Stack: Error: boom/);
        // the form closes and the list is loaded again
        await waitFor(() => expect(searchMock).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(screen.queryByPlaceholderText(trans("support.createTicketTitlePlaceholder"))).toBeNull());
      },
      SUPPORT_TIMEOUT
    );

    it(
      "sends no subscription id when there is no active support subscription",
      async () => {
        createMock.mockResolvedValue([{ key: "LC-3" }]);
        const user = setupUser();
        renderOverview();
        await user.type(await openForm(user), "Printer on fire");

        await user.click(submit());

        await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
        expect(createMock.mock.calls[0][5]).toBeUndefined();
        expect(createMock.mock.calls[0][8]).toBe("");
      },
      SUPPORT_TIMEOUT
    );

    it(
      "keeps the form open when the server creates nothing",
      async () => {
        createMock.mockResolvedValue(null);
        const user = setupUser();
        renderOverview();
        await user.type(await openForm(user), "Printer on fire");

        await user.click(submit());

        await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(submit()).toBeEnabled());
        expect(screen.getByPlaceholderText(trans("support.createTicketTitlePlaceholder"))).toHaveValue("Printer on fire");
        expect(searchMock).toHaveBeenCalledTimes(1);
      },
      SUPPORT_TIMEOUT
    );

    it(
      "keeps the form open and its text when creating the ticket fails",
      async () => {
        createMock.mockRejectedValue(new Error("network"));
        const user = setupUser();
        renderOverview();
        await user.type(await openForm(user), "Printer on fire");

        await user.click(submit());

        await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(submit()).toBeEnabled());
        expect(screen.getByPlaceholderText(trans("support.createTicketTitlePlaceholder"))).toHaveValue("Printer on fire");
      },
      SUPPORT_TIMEOUT
    );

    it(
      "refuses a summary of more than 150 characters",
      async () => {
        const user = setupUser();
        renderOverview();
        const summary = await openForm(user);
        // fireEvent: the input has maxLength 150 and user-event would respect it; this checks the guard of the handler itself
        fireEvent.change(summary, { target: { value: "x".repeat(151) } });

        await user.click(submit());

        expect(createMock).not.toHaveBeenCalled();
        expect(submit()).toBeEnabled();
      },
      SUPPORT_TIMEOUT
    );
  });
});
