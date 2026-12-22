import "@testing-library/jest-dom";
import { screen } from "@testing-library/react";
import { trans } from "i18n";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import {
  ALL_APPLICATIONS_URL,
  DATASOURCE_URL,
  ENVIRONMENT_SETTING,
  FOLDER_URL,
  MARKETPLACE_URL,
  NEWS_URL,
  ORG_HOME_URL,
  QUERY_LIBRARY_URL,
  SETTING_URL,
  SUBSCRIPTION_SETTING,
  SUPPORT_URL,
  TRASH_URL,
  USER_PROFILE_URL,
} from "constants/routesURL";
import { SubscriptionProductsEnum } from "constants/subscriptionConstants";
import { homeTest, homeUser, renderHome } from "test/home/home.test.helpers";
import type { SideBarSectionProps } from "components/layout/SideBarSection";
import ApplicationHome from "./index";

// The sidebar and the router of the admin area are other units: `Layout` is replaced by a list of what it is given (every item
// that its section marks visible, with the name of its route component and its icon drawn), and the pages that the routes lead
// to by named stand-ins. What is tested is the page that decides the sections.
let mockSections: SideBarSectionProps[] = [];
jest.mock("components/layout/Layout", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const React = require("react");
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { useSelector } = require("react-redux");
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { getUser } = require("redux/selectors/usersSelectors");
  return {
    Layout: (props: { sections: SideBarSectionProps[] }) => {
      mockSections = props.sections;
      const user = useSelector(getUser);
      return React.createElement(
        "nav",
        { "data-testid": "sidebar" },
        props.sections.flatMap((section) =>
          section.items
            .filter((item) => (item.visible ? item.visible({ user, applications: [] }) : true))
            .map((item) =>
              React.createElement(
                "a",
                { key: item.routePath, "data-path": item.routePath, "data-comp": (item.routeComp as { name?: string }).name, "data-mobile": String(item.mobileVisible) },
                item.text,
                item.icon ? React.createElement("i", { "data-selected": "true" }, item.icon({ selected: true })) : null,
                item.icon ? React.createElement("i", { "data-selected": "false" }, item.icon({ selected: false })) : null
              )
            )
        )
      );
    },
  };
});
jest.mock("../datasource", () => ({ DatasourceHome: function DatasourceHomeStub() { return null; } }));
jest.mock("../queryLibrary/QueryLibraryEditor", () => ({ QueryLibraryEditor: function QueryLibraryEditorStub() { return null; } }));
jest.mock("pages/setting", () => ({ __esModule: true, default: function SettingStub() { return null; } }));
jest.mock("pages/support", () => ({ Support: function SupportStub() { return null; } }));
jest.mock("pages/setting/subscriptions", () => ({ Subscription: function SubscriptionStub() { return null; } }));
jest.mock("../editor/AppEditor", () => ({ __esModule: true, default: function AppEditorStub() { return null; } }));

const ORG = { id: "org-1", name: "Org One", createdBy: "user-1", commonSettings: {} };
const orgState = (org: unknown = ORG, extra: Record<string, unknown> = {}) => ({ ui: { application: { homeOrg: org }, ...extra } }) as never;
const pathsShown = () => Array.from(document.querySelectorAll("[data-path]")).map((node) => node.getAttribute("data-path"));
const compOf = (path: string) => document.querySelector(`[data-path="${path}"]`)?.getAttribute("data-comp");
const itemOf = (path: string) => mockSections.flatMap((section) => section.items).find((item) => item.routePath === path)!;
const styleNodes = () => Array.from(document.querySelectorAll("style[data-style-src=eval]"));

beforeEach(() => {
  mockSections = [];
  styleNodes().forEach((node) => node.remove());
});

afterEach(() => {
  styleNodes().forEach((node) => node.remove());
});

describe("ApplicationHome loading", () => {
  homeTest("shows the empty loading frame and no sidebar until the user and the workspace are there", () => {
    const { container } = renderHome(<ApplicationHome />, { state: orgState(null) });
    expect(screen.queryByTestId("sidebar")).not.toBeInTheDocument();
    expect(container.querySelector(".ant-layout-content")).toBeEmptyDOMElement();
  });

  homeTest("keeps loading while the user is still being fetched", () => {
    const { container } = renderHome(<ApplicationHome />, {
      state: orgState(ORG, { users: { loadingStates: { fetchingUser: true, fetchUserFinished: false, fetchCurrentUser: "finished" } } }),
    });
    expect(screen.queryByTestId("sidebar")).not.toBeInTheDocument();
    expect(container.querySelector(".ant-layout-content")).toBeEmptyDOMElement();
  });

  homeTest("shows the sidebar once both are there", () => {
    renderHome(<ApplicationHome />, { state: orgState() });
    expect(screen.getByTestId("sidebar")).toBeInTheDocument();
  });

  homeTest("an anonymous visitor makes the page request the home data (dispatch only); a signed-in user does not", () => {
    const anonymous = renderHome(<ApplicationHome />, { user: homeUser({ isAnonymous: true }), state: orgState() });
    expect(anonymous.actionsOfType(ReduxActionTypes.FETCH_HOME_DATA)).toHaveLength(1);
    anonymous.unmount();

    const signedIn = renderHome(<ApplicationHome />, { state: orgState() });
    expect(signedIn.actionsOfType(ReduxActionTypes.FETCH_HOME_DATA)).toHaveLength(0);
  });
});

describe("ApplicationHome preload style", () => {
  homeTest("applies the workspace CSS to the home page when the workspace asks for it", () => {
    renderHome(<ApplicationHome />, { state: orgState({ ...ORG, commonSettings: { applyPreloadCSSToHomePage: true, preloadCSS: ".x { color: red }" } }) });
    const [style] = styleNodes();
    expect(style).toBeDefined();
    expect(style.id).toBe("style-for-root");
    expect(style.textContent).toContain("color:red");
  });

  homeTest("removes an evaluated style when the workspace does not ask for it, or has no CSS", () => {
    const stale = document.createElement("style");
    stale.setAttribute("data-style-src", "eval");
    document.head.appendChild(stale);
    const { unmount } = renderHome(<ApplicationHome />, { state: orgState({ ...ORG, commonSettings: { applyPreloadCSSToHomePage: false, preloadCSS: ".x{}" } }) });
    expect(styleNodes()).toHaveLength(0);
    unmount();

    document.head.appendChild(stale);
    renderHome(<ApplicationHome />, { state: orgState({ ...ORG, commonSettings: { applyPreloadCSSToHomePage: true, preloadCSS: "" } }) });
    expect(styleNodes()).toHaveLength(0);
  });

  homeTest("a workspace without common settings is shown like one that does not ask for the CSS", () => {
    renderHome(<ApplicationHome />, { state: orgState({ id: "org-1", name: "Org One", createdBy: "user-1" }) });
    expect(screen.getByTestId("sidebar")).toBeInTheDocument();
    expect(styleNodes()).toHaveLength(0);
  });
});

describe("ApplicationHome sections", () => {
  homeTest("a developer sees the news, marketplace, apps, data sources, query library, support, settings and trash, not the workspace page", () => {
    renderHome(<ApplicationHome />, { state: orgState() });
    expect(pathsShown()).toEqual([
      USER_PROFILE_URL,
      NEWS_URL,
      MARKETPLACE_URL,
      ALL_APPLICATIONS_URL,
      DATASOURCE_URL,
      QUERY_LIBRARY_URL,
      SUBSCRIPTION_SETTING,
      ENVIRONMENT_SETTING,
      SETTING_URL,
      TRASH_URL,
    ]);
  });

  homeTest("someone who is not a developer sees the profile, the workspace page, the marketplace and the apps only", () => {
    renderHome(<ApplicationHome />, { user: homeUser({ orgDev: false }), state: orgState() });
    expect(pathsShown()).toEqual([USER_PROFILE_URL, ORG_HOME_URL, MARKETPLACE_URL, ALL_APPLICATIONS_URL, ENVIRONMENT_SETTING]);
  });

  homeTest("the pages behind the routes are the ones of the area", () => {
    renderHome(<ApplicationHome />, { state: orgState() });
    expect(compOf(USER_PROFILE_URL)).toBe("UserProfileView");
    expect(compOf(NEWS_URL)).toBe("NewsView");
    expect(compOf(MARKETPLACE_URL)).toBe("MarketplaceView");
    expect(compOf(ALL_APPLICATIONS_URL)).toBe("HomeView");
    expect(compOf(DATASOURCE_URL)).toBe("DatasourceHomeStub");
    expect(compOf(QUERY_LIBRARY_URL)).toBe("QueryLibraryEditorStub");
    expect(compOf(SETTING_URL)).toBe("SettingStub");
    expect(compOf(TRASH_URL)).toBe("TrashView");
    // the folder page is routed but never listed
    expect(itemOf(FOLDER_URL).routeComp.name).toBe("FolderView");
    expect(itemOf(FOLDER_URL).visible?.({ user: homeUser(), applications: [] })).toBe(false);
  });

  homeTest("without a support subscription the support entry leads to the subscription settings, with an active one to support", () => {
    const { unmount } = renderHome(<ApplicationHome />, { state: orgState() });
    expect(compOf(SUBSCRIPTION_SETTING)).toBe("SettingStub");
    expect(compOf(SUPPORT_URL)).toBeUndefined();
    expect(document.querySelector(`[data-path="${SUBSCRIPTION_SETTING}"]`)?.getAttribute("data-mobile")).toBe("true");
    unmount();

    renderHome(<ApplicationHome />, {
      state: orgState(ORG, { subscriptions: { subscriptions: [{ product: SubscriptionProductsEnum.SUPPORT, status: "active" }] } }),
    });
    expect(compOf(SUPPORT_URL)).toBe("SupportStub");
    expect(compOf(SUBSCRIPTION_SETTING)).toBeUndefined();
  });

  homeTest("a support subscription that is not active, or for another product, does not count", () => {
    renderHome(<ApplicationHome />, {
      state: orgState(ORG, {
        subscriptions: {
          subscriptions: [
            { product: SubscriptionProductsEnum.SUPPORT, status: "canceled" },
            { product: SubscriptionProductsEnum.AIROBOT, status: "active" },
          ],
        },
      }),
    });
    expect(compOf(SUPPORT_URL)).toBeUndefined();
    expect(compOf(SUBSCRIPTION_SETTING)).toBe("SettingStub");
  });

  homeTest("the enterprise entry is offered only while no license is active", () => {
    const { unmount } = renderHome(<ApplicationHome />, { state: orgState() });
    expect(pathsShown()).toContain(ENVIRONMENT_SETTING);
    unmount();

    renderHome(<ApplicationHome />, { state: orgState(ORG, { enterprise: { enterprise: { eeActive: true, remainingAPICalls: 5 } } }) });
    expect(pathsShown()).not.toContain(ENVIRONMENT_SETTING);
  });

  homeTest("a license without remaining API calls does not hide the enterprise entry", () => {
    renderHome(<ApplicationHome />, { state: orgState(ORG, { enterprise: { enterprise: { eeActive: true, remainingAPICalls: 0 } } }) });
    expect(pathsShown()).toContain(ENVIRONMENT_SETTING);
  });

  homeTest("the item labels are the translated names and every icon draws for the selected and the plain state", () => {
    renderHome(<ApplicationHome />, { state: orgState() });
    expect(screen.getByText(trans("home.profile"))).toBeInTheDocument();
    expect(screen.getByText(trans("home.allApplications"))).toBeInTheDocument();
    expect(screen.getByText(trans("settings.title"))).toBeInTheDocument();
    expect(document.querySelectorAll('i[data-selected="true"] svg').length).toBeGreaterThan(5);
    expect(document.querySelectorAll('i[data-selected="false"] svg').length).toBeGreaterThan(5);
  });
});

describe("ApplicationHome selection rules", () => {
  homeTest("the apps entry is selected on the list and on every folder page, not elsewhere", () => {
    renderHome(<ApplicationHome />, { state: orgState() });
    const { onSelected } = itemOf(ALL_APPLICATIONS_URL);
    expect(onSelected?.(ALL_APPLICATIONS_URL, ALL_APPLICATIONS_URL)).toBe(true);
    expect(onSelected?.(ALL_APPLICATIONS_URL, "/folder/f-1")).toBe(true);
    expect(onSelected?.(ALL_APPLICATIONS_URL, TRASH_URL)).toBe(false);
    expect(onSelected?.(ALL_APPLICATIONS_URL, "/apps/abc/edit")).toBe(false);
  });

  homeTest("the data source and settings entries are selected for every page below their own first path segment", () => {
    renderHome(<ApplicationHome />, { state: orgState() });
    const datasource = itemOf(DATASOURCE_URL).onSelected!;
    expect(datasource(DATASOURCE_URL, "/datasource/new/mysql")).toBe(true);
    expect(datasource(DATASOURCE_URL, "/setting/datasource")).toBe(false);
    const setting = itemOf(SETTING_URL).onSelected!;
    expect(setting(SETTING_URL, "/setting/environments")).toBe(true);
    expect(setting(SETTING_URL, "/datasource")).toBe(false);
  });

  homeTest("only the developer-only entries are hidden from a viewer, whatever the applications are", () => {
    renderHome(<ApplicationHome />, { state: orgState() });
    const viewer = homeUser({ orgDev: false });
    const developer = homeUser({ orgDev: true });
    [NEWS_URL, DATASOURCE_URL, QUERY_LIBRARY_URL, SUBSCRIPTION_SETTING, SETTING_URL, TRASH_URL].forEach((path) => {
      expect(itemOf(path).visible?.({ user: viewer, applications: [] })).toBe(false);
      expect(itemOf(path).visible?.({ user: developer, applications: [] })).toBe(true);
    });
    expect(itemOf(ORG_HOME_URL).visible?.({ user: viewer, applications: [] })).toBe(true);
    expect(itemOf(ORG_HOME_URL).visible?.({ user: developer, applications: [] })).toBe(false);
  });
});
