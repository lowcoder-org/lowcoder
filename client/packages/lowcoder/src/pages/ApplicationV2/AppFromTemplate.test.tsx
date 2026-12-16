import "@testing-library/jest-dom";
import { screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { ERROR_CODES } from "constants/apiConstants";
import { ALL_APPLICATIONS_URL, APPLICATION_VIEW_URL } from "constants/routesURL";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import { homeTest, renderHome, spyHistory } from "test/home/home.test.helpers";
import AppFromTemplate from "./AppFromTemplate";

const URL_CREATE = "/applications/createFromTemplate";
const TEMPLATE_ID = "tpl-9";

const mount = () => renderHome(<AppFromTemplate />, { route: `/template/${TEMPLATE_ID}`, path: "/template/:templateId" });

describe("AppFromTemplate", () => {
  homeTest("tells the user that the app is being created and asks the server for the template of the route", async () => {
    const http = stubApi({ post: { [URL_CREATE]: { success: true, data: { applicationInfoView: { applicationId: "new-1" } } } } });
    spyHistory();
    mount();
    expect(screen.getByText(trans("createAppButton.creating"))).toBeInTheDocument();

    await waitFor(() => expect(http.callsTo("post", URL_CREATE)).toHaveLength(1));
    expect(http.callsTo("post", URL_CREATE)[0].params).toEqual({ templateId: TEMPLATE_ID });
  });

  homeTest("opens the new app in the editor, replacing the template page in the history", async () => {
    stubApi({ post: { [URL_CREATE]: { success: true, data: { applicationInfoView: { applicationId: "new-1" } } } } });
    const { replace, push } = spyHistory();
    mount();
    await waitFor(() => expect(replace).toHaveBeenCalledWith(APPLICATION_VIEW_URL("new-1", "edit")));
    expect(push).not.toHaveBeenCalled();
  });

  homeTest("a refusal of the server is reported and the user goes back to the app list", async () => {
    stubApi({ post: { [URL_CREATE]: { success: false, message: "no such template" } } });
    const { replace } = spyHistory();
    const { messages } = mount();
    await waitFor(() => expect(messages.error).toHaveBeenCalledWith(trans("home.importError", { message: "no such template" })));
    expect(replace).toHaveBeenCalledWith(ALL_APPLICATIONS_URL);
  });

  homeTest("a request that was not authorised is reported but leaves the redirect to the sign-in page", async () => {
    stubApi({ post: { [URL_CREATE]: rejection({ code: ERROR_CODES.REQUEST_NOT_AUTHORISED, message: "sign in first" }) } });
    const { replace } = spyHistory();
    const { messages } = mount();
    await waitFor(() => expect(messages.error).toHaveBeenCalledWith(trans("home.importError", { message: "sign in first" })));
    expect(replace).not.toHaveBeenCalled();
  });
});
