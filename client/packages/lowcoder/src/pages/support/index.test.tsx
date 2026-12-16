import { screen } from "@testing-library/react";
import { SUPPORT_URL } from "constants/routesURL";
import { trans } from "i18n";
import { getTicket, searchCustomerTickets } from "@lowcoder-ee/api/supportApi";
import { stubMatchMedia } from "test/browser.test.helpers";
import { renderAppPageWithActions, signedInUser, userState } from "test/pagesMisc/pagesMisc.test.helpers";
import { Support } from "./index";

// The support api talks to its own axios instance: the pages are tested against the module functions (plan p15 §8 item 10).
jest.mock("@lowcoder-ee/api/supportApi", () => ({
  searchCustomerTickets: jest.fn(),
  getTicket: jest.fn(),
  createTicket: jest.fn(),
}));
jest.mock("react-quill-new", () => ({ __esModule: true, default: () => null }));

const ROUTES_TIMEOUT = 20000;
const TICKET_ID = "LC-42";

beforeEach(() => {
  stubMatchMedia(false);
  (searchCustomerTickets as jest.Mock).mockResolvedValue([]);
  (getTicket as jest.Mock).mockResolvedValue(null);
});

function renderSupport(route: string) {
  return renderAppPageWithActions(<Support />, { route, preloadedState: userState(signedInUser()) });
}

describe("Support routes", () => {
  it(
    "shows the overview at the support url",
    async () => {
      renderSupport(SUPPORT_URL);

      expect(await screen.findByRole("button", { name: trans("support.newSupportTicket") })).toBeInTheDocument();
      expect(searchCustomerTickets).toHaveBeenCalledTimes(1);
      expect(getTicket).not.toHaveBeenCalled();
    },
    ROUTES_TIMEOUT
  );

  it(
    "shows the ticket page at the details url with the ticket id of the url",
    async () => {
      renderSupport(`${SUPPORT_URL}/details/${TICKET_ID}`);

      expect(await screen.findByText(`Error: ${trans("support.ticketNotFound")}`)).toBeInTheDocument();
      expect(getTicket).toHaveBeenCalledWith(TICKET_ID);
      expect(searchCustomerTickets).not.toHaveBeenCalled();
    },
    ROUTES_TIMEOUT
  );

  it(
    "shows nothing for another url below the support url",
    () => {
      const { container } = renderSupport(`${SUPPORT_URL}/unknown`);
      expect(container.textContent).toBe("");
      expect(searchCustomerTickets).not.toHaveBeenCalled();
      expect(getTicket).not.toHaveBeenCalled();
    },
    ROUTES_TIMEOUT
  );
});
