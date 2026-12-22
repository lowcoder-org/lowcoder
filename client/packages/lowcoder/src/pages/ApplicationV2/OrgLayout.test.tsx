import "@testing-library/jest-dom";
import { screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { AppTypeEnum } from "constants/applicationConstants";
import { SERVER_HOST } from "constants/apiConstants";
import { ALL_APPLICATIONS_URL, ORG_HOME_URL } from "constants/routesURL";
import { setupUser } from "test/user.test.helpers";
import { appMeta, homeTest, renderHome, spyHistory } from "test/home/home.test.helpers";
import { OrgLayout } from "./OrgLayout";
import { OrgView } from "./OrgView";

// The embedded app of a workspace home page is another unit (appView): it is replaced by a stand-in that shows what it was given.
jest.mock("appView/LowcoderAppView", () => ({
  LowcoderAppView: (props: { appId: string; baseUrl: string }) => <div data-testid="home-app" data-app-id={props.appId} data-base-url={props.baseUrl} />,
}));

const ORG = { id: "org-1", name: "Org One", createdBy: "user-1", commonSettings: {} };
const stateWith = (homeOrg: unknown, applicationList: unknown[] = []) => ({ ui: { application: { homeOrg, applicationList } } }) as never;

const APPS = [
  appMeta({ applicationId: "a1", createBy: "alice" }),
  appMeta({ applicationId: "a2", createBy: "bob" }),
  appMeta({ applicationId: "a3", createBy: "carol" }),
  appMeta({ applicationId: "m1", createBy: "bob", applicationType: AppTypeEnum.Module }),
  appMeta({ applicationId: "gone", createBy: "bob", applicationStatus: "RECYCLED" }),
];

describe("OrgLayout", () => {
  homeTest("names the workspace under the heading and links back home and to the workspace page", async () => {
    const { push } = spyHistory();
    const user = setupUser();
    renderHome(<OrgLayout />, { state: stateWith(ORG), route: "/somewhere" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(trans("home.orgHomeTitle"));
    expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent("Org One");

    await user.click(screen.getByText(trans("home.home")));
    expect(push).toHaveBeenLastCalledWith(ALL_APPLICATIONS_URL);
    await user.click(screen.getByText(trans("home.yourOrg")));
    expect(push).toHaveBeenLastCalledWith(ORG_HOME_URL);
  });

  homeTest("the breadcrumb entries of the page lead to their own paths, and not to the page the user is on", async () => {
    const { push } = spyHistory();
    const user = setupUser();
    renderHome(
      <OrgLayout
        breadcrumb={[
          { text: "Sub", path: "/org/sub" },
          { text: "Here", path: "/here" },
        ]}
      />,
      { state: stateWith(ORG), route: "/here" }
    );
    await user.click(screen.getByText("Sub"));
    expect(push).toHaveBeenCalledWith("/org/sub");
    push.mockClear();
    await user.click(screen.getByText("Here"));
    expect(push).not.toHaveBeenCalled();
  });

  homeTest("a link to the page the user is on does not navigate", async () => {
    const { push } = spyHistory();
    const user = setupUser();
    renderHome(<OrgLayout />, { state: stateWith(ORG), route: ALL_APPLICATIONS_URL });
    await user.click(screen.getByText(trans("home.home")));
    expect(push).not.toHaveBeenCalled();
    renderHome(<OrgLayout />, { state: stateWith(ORG), route: ORG_HOME_URL });
    await user.click(screen.getAllByText(trans("home.yourOrg")).pop()!);
    expect(push).not.toHaveBeenCalled();
  });

  homeTest("without a home page it counts the apps others shared with the user, normal apps only, and links to the list", async () => {
    const { replace } = spyHistory();
    const user = setupUser();
    renderHome(<OrgLayout />, { state: stateWith(ORG, APPS) });

    const target = document.querySelector("[data-target]") as HTMLElement;
    expect(target.getAttribute("data-target")).toBe("2");
    expect(screen.getByText(trans("profile.sharedApps"))).toBeInTheDocument();
    expect(screen.queryByTestId("home-app")).not.toBeInTheDocument();

    await user.click(screen.getByText(trans("home.show")));
    expect(replace).toHaveBeenCalledWith(ALL_APPLICATIONS_URL);
  });

  homeTest("with a home page it embeds that app of the workspace from the server instead of the statistics", async () => {
    renderHome(<OrgLayout />, { state: stateWith({ ...ORG, commonSettings: { defaultHomePage: "home-app-1" } }, APPS) });
    const embedded = await screen.findByTestId("home-app");
    expect(embedded).toHaveAttribute("data-app-id", "home-app-1");
    // no SDK base URL is configured in the tests, so the app comes from the server of the page
    expect(embedded).toHaveAttribute("data-base-url", SERVER_HOST);
    expect(screen.queryByText(trans("profile.sharedApps"))).not.toBeInTheDocument();
  });

  homeTest("without a workspace in the store it still renders, with no name", () => {
    renderHome(<OrgLayout />, { state: stateWith(null) });
    expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent("");
    expect(document.querySelector("[data-target]")?.getAttribute("data-target")).toBe("0");
  });
});

describe("OrgView", () => {
  homeTest("titles the tab with the workspace page title and shows the layout", async () => {
    renderHome(<OrgView />, { state: stateWith(ORG) });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(trans("home.orgHomeTitle"));
    await waitFor(() => expect(document.title).toBe(trans("home.orgHomeTitle")));
  });
});
