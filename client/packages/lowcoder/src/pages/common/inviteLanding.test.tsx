import { act, screen, waitFor } from "@testing-library/react";
import { Route } from "react-router-dom";
import { SERVER_ERROR_CODES } from "constants/apiConstants";
import { BASE_URL } from "constants/routesURL";
import { trans } from "i18n";
import history from "util/history";
import { axiosError, failure, rejection, stubApi } from "test/httpBoundary.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { renderAppPage, userState } from "test/pagesMisc/pagesMisc.test.helpers";
import InviteLanding from "./inviteLanding";

const INVITATION_ID = "inv-77";
const ACCEPT_URL = `/invitation/${INVITATION_ID}/invite`;
const ROUTE = `/invite/${INVITATION_ID}`;
const ROUTE_PATH = "/invite/:invitationId";
const INVITED_ORG_ID = "org-9";
const NAVIGATION_TIMEOUT = 500;

beforeEach(() => {
  history.replace("/start");
  registerRestorer(() => history.replace("/"));
});

function renderLanding(preloadedState = userState()) {
  return renderAppPage(<Route path={ROUTE_PATH} component={InviteLanding} />, {
    route: ROUTE,
    preloadedState,
  });
}

describe("InviteLanding", () => {
  it("renders nothing and sends no request until the user fetch is finished", () => {
    const api = stubApi({});
    const { container } = renderLanding({});
    expect(container.textContent).toBe("");
    expect(api.calls()).toEqual([]);
  });

  it("accepts the invitation with the id of the route, shows the success message and leaves for the base url", async () => {
    jest.useFakeTimers();
    registerRestorer(() => jest.useRealTimers());
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
    registerRestorer(() => consoleError.mockRestore());
    const api = stubApi({ get: { [ACCEPT_URL]: { success: true } } });

    renderLanding();

    expect(await screen.findByText(trans("orgSettings.inviteSuccessMessage"))).toBeInTheDocument();
    expect(api.callsTo("get", ACCEPT_URL)).toHaveLength(1);
    // the page leaves through window.location (not the history), 500 ms later: jsdom reports the navigation it cannot do
    expect(consoleError).not.toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("navigation") }));
    act(() => {
      jest.advanceTimersByTime(NAVIGATION_TIMEOUT);
    });
    expect(consoleError).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("navigation") }));
    expect(history.location.pathname).toBe("/start");
  });

  it("sends a user who is not logged in to the organization login with the invitation info in the state", async () => {
    const inviteInfo = { invitedOrganizationId: INVITED_ORG_ID, invitedOrganizationName: "Nine" };
    stubApi({ get: { [ACCEPT_URL]: { success: false, code: SERVER_ERROR_CODES.INVITE_USER_NOT_LOGIN, data: inviteInfo } } });

    renderLanding();

    await waitFor(() => expect(history.location.pathname).toBe(`/org/${INVITED_ORG_ID}/auth/login`));
    expect(history.location.state).toEqual({ inviteInfo: { ...inviteInfo, invitationId: INVITATION_ID } });
  });

  it("shows the message of the server and goes back to the base url when the invitation is refused", async () => {
    stubApi({ get: { [ACCEPT_URL]: { success: false, code: 1, message: "Invitation expired" } } });

    renderLanding();

    expect(await screen.findByText("Invitation expired")).toBeInTheDocument();
    await waitFor(() => expect(history.location.pathname).toBe(BASE_URL));
  });

  it("falls back to the translated failure message when the server gives none", async () => {
    stubApi({ get: { [ACCEPT_URL]: { success: false, code: 1 } } });

    renderLanding();

    expect(await screen.findByText(trans("orgSettings.inviteFailMessage"))).toBeInTheDocument();
    await waitFor(() => expect(history.location.pathname).toBe(BASE_URL));
  });

  it("shows the error of a failed request and goes back to the base url", async () => {
    stubApi({ get: { [ACCEPT_URL]: rejection(new Error("Network down")) } });

    renderLanding();

    expect(await screen.findByText("Network down")).toBeInTheDocument();
    await waitFor(() => expect(history.location.pathname).toBe(BASE_URL));
  });

  it("goes to the base url when the route carries no invitation id", async () => {
    const api = stubApi({});
    renderAppPage(<Route path="/" render={(routeProps) => <InviteLanding {...(routeProps as any)} />} />, {
      route: "/noid",
      preloadedState: userState(),
    });

    await waitFor(() => expect(history.location.pathname).toBe(BASE_URL));
    expect(api.calls()).toEqual([]);
  });

  it("shows the body message of a server error answer that the failure interceptor resolves", async () => {
    stubApi({ get: { [ACCEPT_URL]: failure(axiosError(500, { success: false, message: "Server exploded" })) } });

    renderLanding();

    expect(await screen.findByText("Server exploded")).toBeInTheDocument();
  });
});
