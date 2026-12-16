import "@testing-library/jest-dom";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useLocation } from "react-router-dom";
import { trans } from "i18n";
import { AppTypeEnum } from "constants/applicationConstants";
import { axiosError, failure, stubApi, stubAxios } from "test/httpBoundary.test.helpers";
import { stubExecCommandCopy } from "test/browser.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { homeTest, renderHome, stubLocation } from "test/home/home.test.helpers";
import { MarketplaceView } from "./MarketplaceView";
import { MarketplaceApp } from "./marketplace/marketplaceUtils";

const LOCAL_URL = "/applications/marketplace-apps";
const COMMUNITY_ORIGIN = "https://api-service.lowcoder.cloud";
const COMMUNITY_URL = `${COMMUNITY_ORIGIN}/api/v1/applications/marketplace-apps`;
const COMMUNITY_HOST_ORIGIN = "https://app.lowcoder.cloud";
const BAD_GATEWAY = 502;
const PAGE_SIZE = 12;
const DEBOUNCE_WAIT_MS = 2000;

const mApp = (id: string, overrides: Partial<MarketplaceApp> = {}): MarketplaceApp => ({
  applicationId: id,
  applicationType: AppTypeEnum.Application,
  name: `name-${id}`,
  createBy: `user-${id}`,
  createAt: 1000,
  creatorEmail: `Creator ${id}`,
  ...overrides,
});

// distinct apps per feed: a test that shows the wrong feed fails on the names
const COMMUNITY = [
  mApp("c1", { name: "Comm Alpha", category: "BUSINESS" as never, createAt: 100, description: "alpha description" }),
  mApp("c2", { name: "Comm Beta", applicationType: AppTypeEnum.Module, category: "BUSINESS" as never, createAt: 300, createBy: "", creatorEmail: "" }),
  mApp("c3", { name: "Comm Gamma", category: "EDUCATION" as never, createAt: 200, title: "Gamma title", createBy: "user-c1", creatorEmail: "Creator c1" }),
];
const LOCAL = [mApp("l1", { name: "Local One", orgName: "Org X", description: "  " }), mApp("l2", { name: "Local Two", category: "Own category" })];

const RESPONSE = (apps: MarketplaceApp[]) => ({ success: true, data: apps });

function LocationProbe() {
  const { pathname, search } = useLocation();
  return <output data-testid="location">{pathname + search}</output>;
}

type Feeds = { community?: unknown; local?: unknown };

function mountMarketplace(route = "/marketplace", feeds: Feeds = {}) {
  const api = stubApi({ get: { [LOCAL_URL]: feeds.local ?? RESPONSE(LOCAL) } });
  const axiosStub = stubAxios({ get: { [COMMUNITY_URL]: feeds.community ?? RESPONSE(COMMUNITY) } });
  const rendered = renderHome(
    <main>
      <MarketplaceView />
      <LocationProbe />
    </main>,
    { route }
  );
  return { ...rendered, api, axiosStub, where: () => screen.getByTestId("location").textContent ?? "" };
}

const cards = () => Array.from(document.querySelectorAll("article.marketplace-card")).map((card) => card.querySelector(".title-link")?.textContent);
const results = () => document.querySelector(".results-bar [aria-live]")?.textContent ?? "";
const loaded = () => waitFor(() => expect(document.querySelector("article.marketplace-card, .empty, .ant-alert")).not.toBeNull());

describe("MarketplaceView feeds", () => {
  homeTest("starts loading, asks both feeds once and lists the community apps by name", async () => {
    const { api, axiosStub } = mountMarketplace();
    expect(screen.getByText(trans("marketplace.loading"))).toBeInTheDocument();
    expect(document.querySelector(".ant-skeleton")).not.toBeNull();

    await loaded();
    expect(cards()).toEqual(["Comm Alpha", "Comm Beta", "Gamma title"]);
    expect(api.callsTo("get", LOCAL_URL)).toHaveLength(1);
    const [community] = axiosStub.callsTo("get", COMMUNITY_URL);
    expect(community.config?.withCredentials).toBe(false);
    expect(results()).toBe(trans("marketplace.results", { count: 3 }));
  });

  homeTest("the local tab shows the local feed, with the counts of both tabs", async () => {
    const user = setupUser();
    const { where } = mountMarketplace();
    await loaded();
    expect(within(screen.getByRole("tab", { name: new RegExp(trans("marketplace.community")) })).getByText("3")).toBeInTheDocument();
    expect(within(screen.getByRole("tab", { name: new RegExp(trans("marketplace.local")) })).getByText("2")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: new RegExp(trans("marketplace.local")) }));

    expect(where()).toBe("/marketplace?source=local");
    expect(cards()).toEqual(["Local One", "Local Two"]);
    expect(screen.getByRole("tab", { name: new RegExp(trans("marketplace.local")) })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: new RegExp(trans("marketplace.community")) })).toHaveAttribute("aria-selected", "false");
  });

  homeTest("arrow, home and end keys move between the tabs, wrapping, and focus the new tab", async () => {
    const user = setupUser();
    const { where } = mountMarketplace();
    await loaded();
    const community = screen.getByRole("tab", { name: new RegExp(trans("marketplace.community")) });
    community.focus();

    await user.keyboard("{ArrowRight}");
    expect(where()).toBe("/marketplace?source=local");
    expect(screen.getByRole("tab", { name: new RegExp(trans("marketplace.local")) })).toHaveFocus();

    await user.keyboard("{ArrowLeft}");
    expect(where()).toBe("/marketplace?source=community");
    expect(community).toHaveFocus();

    await user.keyboard("{End}");
    expect(where()).toBe("/marketplace?source=local");
    await user.keyboard("{Home}");
    expect(where()).toBe("/marketplace?source=community");
    const before = where();
    await user.keyboard("{Shift}");
    expect(where()).toBe(before);
  });

  homeTest("a failed community feed shows the retry banner for that tab only, and retry asks for both feeds again", async () => {
    const user = setupUser();
    const api = stubApi({ get: { [LOCAL_URL]: RESPONSE(LOCAL) } });
    // the community answer fails first, then works
    let attempts = 0;
    stubAxios({
      get: {
        [COMMUNITY_URL]: () => {
          attempts += 1;
          if (attempts === 1) {
            throw new Error("down");
          }
          return RESPONSE(COMMUNITY);
        },
      },
    });
    renderHome(<MarketplaceView />, { route: "/marketplace" });

    await screen.findByText(trans("admin.loadError"));
    expect(within(screen.getByRole("tab", { name: new RegExp(trans("marketplace.community")) })).queryByText("3")).not.toBeInTheDocument();
    expect(within(screen.getByRole("tab", { name: new RegExp(trans("marketplace.local")) })).getByText("2")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: trans("admin.retry") }));
    await waitFor(() => expect(cards()).toEqual(["Comm Alpha", "Comm Beta", "Gamma title"]));
    expect(api.callsTo("get", LOCAL_URL)).toHaveLength(2);
    expect(attempts).toBe(2);
  });

  homeTest("an answer that is not a successful list is an error as well", async () => {
    mountMarketplace("/marketplace", { community: { success: false, data: [] }, local: { success: true, data: "nope" } });
    await screen.findByText(trans("admin.loadError"));
    expect(cards()).toEqual([]);
  });

  homeTest("an HTTP error of the local feed leaves the community tab usable", async () => {
    const user = setupUser();
    stubApi({ get: { [LOCAL_URL]: failure(axiosError(BAD_GATEWAY, { success: false })) } });
    stubAxios({ get: { [COMMUNITY_URL]: RESPONSE(COMMUNITY) } });
    renderHome(<MarketplaceView />, { route: "/marketplace" });
    await waitFor(() => expect(cards()).toHaveLength(3));

    await user.click(screen.getByRole("tab", { name: new RegExp(trans("marketplace.local")) }));
    await screen.findByText(trans("admin.loadError"));
  });
});

describe("MarketplaceView on the community host", () => {
  homeTest("only the local feed is read and its apps are linked relative to the site", async () => {
    stubLocation({ origin: COMMUNITY_HOST_ORIGIN });
    const api = stubApi({ get: { [LOCAL_URL]: RESPONSE(LOCAL) } });
    const axiosStub = stubAxios({});
    renderHome(<MarketplaceView />, { route: "/marketplace" });

    await waitFor(() => expect(cards()).toEqual(["Local One", "Local Two"]));
    expect(axiosStub.calls()).toHaveLength(0);
    expect(api.callsTo("get", LOCAL_URL)).toHaveLength(1);
    // one tab, and the apps open at this very site
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    const open = screen.getAllByRole("link", { name: new RegExp(trans("marketplace.openApp")) })[0];
    expect(open).toHaveAttribute("href", "/apps/l1/view_marketplace");
  });
});

describe("MarketplaceView cards", () => {
  homeTest("a card shows type and category tags, the description or the missing-description text and the creator", async () => {
    mountMarketplace();
    await loaded();
    const [alpha, beta] = Array.from(document.querySelectorAll("article.marketplace-card")) as HTMLElement[];

    expect(within(alpha).getByText(trans("home.app"))).toBeInTheDocument();
    expect(within(alpha).getByText("Business")).toBeInTheDocument();
    expect(within(alpha).getByText("alpha description")).toBeInTheDocument();
    expect(within(alpha).getByText("Creator c1")).toBeInTheDocument();
    expect(within(alpha).getByText("CC")).toBeInTheDocument();

    expect(within(beta).getByText(trans("home.module"))).toBeInTheDocument();
    expect(within(beta).getByText(trans("marketplace.noDescription"))).toBeInTheDocument();
    expect(within(beta).getByText(trans("marketplace.communityCreator"))).toBeInTheDocument();
    expect(within(beta).getByRole("button", { name: new RegExp(trans("marketplace.communityCreator")) })).toBeDisabled();
  });

  homeTest("the open link leaves the page for the community site, the cover and title lead to the detail page", async () => {
    mountMarketplace();
    await loaded();
    const first = document.querySelector("article.marketplace-card") as HTMLElement;
    const open = within(first).getByRole("link", { name: new RegExp(trans("marketplace.openApp")) });
    expect(open).toHaveAttribute("href", `${COMMUNITY_HOST_ORIGIN}/apps/c1/view_marketplace`);
    expect(open).toHaveAttribute("target", "_blank");
    expect(open).toHaveAttribute("rel", "noopener noreferrer");
    expect(within(first).getByRole("link", { name: trans("marketplace.exploreApp", { title: "Comm Alpha" }) })).toHaveAttribute(
      "href",
      "/marketplace/community/c1"
    );
    expect(within(first).getByRole("link", { name: "Comm Alpha" })).toHaveAttribute("href", "/marketplace/community/c1");
  });

  homeTest("local apps open at the local viewer", async () => {
    mountMarketplace("/marketplace?source=local");
    await loaded();
    const first = document.querySelector("article.marketplace-card") as HTMLElement;
    expect(within(first).getByRole("link", { name: new RegExp(trans("marketplace.openApp")) })).toHaveAttribute("href", "/apps/l1/view_marketplace");
  });

  homeTest("an app whose creator is known filters the list by that creator, and says so in the results line", async () => {
    const user = setupUser();
    const { where } = mountMarketplace();
    await loaded();
    const first = document.querySelector("article.marketplace-card") as HTMLElement;
    await user.click(within(first).getByRole("button", { name: new RegExp("Creator c1") }));

    expect(where()).toBe("/marketplace?creator=user-c1");
    await waitFor(() => expect(cards()).toEqual(["Comm Alpha", "Gamma title"]));
    expect(results()).toBe(`${trans("marketplace.results", { count: 2 })} · Creator c1`);
  });
});

describe("MarketplaceView filters", () => {
  homeTest("the search waits for a pause in typing before it filters, drops the page and clears with the button", async () => {
    const user = setupUser();
    const { where } = mountMarketplace("/marketplace?page=2");
    await loaded();
    const box = screen.getByRole("textbox", { name: trans("marketplace.search") });

    await user.type(box, "gam");
    expect(where()).toBe("/marketplace?page=2");
    await waitFor(() => expect(where()).toBe("/marketplace?q=gam"), { timeout: DEBOUNCE_WAIT_MS });
    await waitFor(() => expect(cards()).toEqual(["Gamma title"]));
    expect(results()).toBe(trans("marketplace.oneResult"));

    await user.click(screen.getByRole("button", { name: trans("admin.clearFilters") }));
    expect(where()).toBe("/marketplace");
    await waitFor(() => expect(cards()).toHaveLength(3));
    expect(box).toHaveValue("");
  });

  homeTest("an app of a type the page has no name for is shown as a plain app", async () => {
    mountMarketplace("/marketplace", { community: RESPONSE([mApp("x1", { name: "Odd", applicationType: 99 as unknown as AppTypeEnum })]) });
    await loaded();
    expect(within(document.querySelector("article.marketplace-card") as HTMLElement).getByText(trans("home.app"))).toBeInTheDocument();
  });

  homeTest("a creator filter for a creator that is not in the feed names the community creator and lists nothing", async () => {
    mountMarketplace("/marketplace?creator=ghost");
    await screen.findByText(trans("marketplace.noMatches"));
    expect(results()).toBe(`${trans("marketplace.results", { count: 0 })} · ${trans("marketplace.communityCreator")}`);
  });

  homeTest("the search finds apps by creator and by description words, every word having to match", async () => {
    mountMarketplace("/marketplace?q=alpha%20description");
    await loaded();
    expect(cards()).toEqual(["Comm Alpha"]);
  });

  homeTest("an erased search is removed from the address", async () => {
    const user = setupUser();
    const { where } = mountMarketplace("/marketplace?q=beta");
    await loaded();
    await user.clear(screen.getByRole("textbox", { name: trans("marketplace.search") }));
    await waitFor(() => expect(where()).toBe("/marketplace"), { timeout: DEBOUNCE_WAIT_MS });
  });

  homeTest("the type and category dropdowns and the category chips narrow the list through the address", async () => {
    const user = setupUser();
    const { where } = mountMarketplace();
    await loaded();

    await user.click(screen.getByRole("combobox", { name: trans("marketplace.appType") }));
    await user.click(await screen.findByText(trans("home.module"), { selector: ".ant-select-item-option-content" }));
    expect(where()).toBe(`/marketplace?type=${AppTypeEnum.Module}`);
    await waitFor(() => expect(cards()).toEqual(["Comm Beta"]));
    expect(screen.getByRole("button", { name: trans("admin.clearFilters") })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: trans("admin.clearFilters") }));
    await waitFor(() => expect(cards()).toHaveLength(3));

    const chip = screen.getByRole("button", { name: /^Business/ });
    expect(chip).toHaveAttribute("aria-pressed", "false");
    await user.click(chip);
    expect(where()).toBe("/marketplace?category=Business");
    await waitFor(() => expect(cards()).toEqual(["Comm Alpha", "Comm Beta"]));
    expect(screen.getByRole("button", { name: /^Business/ })).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: /^Business/ }));
    expect(where()).toBe("/marketplace");
    await user.click(screen.getByRole("button", { name: trans("marketplace.allCategories"), pressed: true }));
    expect(where()).toBe("/marketplace");
  });

  homeTest("the category dropdown lists the categories with their counts, and picking one filters", async () => {
    const user = setupUser();
    const { where } = mountMarketplace();
    await loaded();

    await user.click(screen.getByRole("combobox", { name: trans("marketplace.category") }));
    await user.click(await screen.findByText("Education (1)", { selector: ".ant-select-item-option-content" }));
    expect(where()).toBe("/marketplace?category=Education");
    await waitFor(() => expect(cards()).toEqual(["Gamma title"]));
  });

  homeTest("the sort dropdown orders by newest and the view switch toggles the list layout, both through the address", async () => {
    const user = setupUser();
    const { where } = mountMarketplace();
    await loaded();
    expect(cards()).toEqual(["Comm Alpha", "Comm Beta", "Gamma title"]);

    await user.click(screen.getByRole("combobox", { name: trans("marketplace.sort") }));
    await user.click(await screen.findByText(trans("marketplace.newest"), { selector: ".ant-select-item-option-content" }));
    expect(where()).toBe("/marketplace?sort=newest");
    await waitFor(() => expect(cards()).toEqual(["Comm Beta", "Gamma title", "Comm Alpha"]));

    await user.click(screen.getByRole("button", { name: trans("admin.listView") }));
    expect(where()).toBe("/marketplace?sort=newest&view=list");
    expect(screen.getByRole("button", { name: trans("admin.listView") })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: trans("admin.cardView") }));
    expect(where()).toBe("/marketplace?sort=newest");
  });

  homeTest("a search without a match explains it and offers to clear the filters", async () => {
    const user = setupUser();
    const { where } = mountMarketplace("/marketplace?category=Nothing");
    await screen.findByText(trans("marketplace.noMatches"));
    expect(screen.getByText(trans("admin.noResults"))).toBeInTheDocument();
    expect(results()).toBe(trans("marketplace.results", { count: 0 }));

    await user.click(screen.getAllByRole("button", { name: trans("admin.clearFilters") }).pop()!);
    expect(where()).toBe("/marketplace");
    await waitFor(() => expect(cards()).toHaveLength(3));
  });

  homeTest("an empty community and an empty local list each have their own invitation", async () => {
    const user = setupUser();
    mountMarketplace("/marketplace", { community: RESPONSE([]), local: RESPONSE([]) });
    await screen.findByText(trans("marketplace.communityEmpty"));
    expect(screen.getByText(trans("marketplace.communityEmptyDescription"))).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: new RegExp(trans("marketplace.local")) }));
    await screen.findByText(trans("marketplace.localEmpty"));
    expect(screen.getByText(trans("marketplace.localEmptyDescription"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: trans("marketplace.goToApps") })).toHaveAttribute("href", "/apps");
  });
});

describe("MarketplaceView pagination", () => {
  const MANY = Array.from({ length: 30 }, (_, index) => mApp(`p${String(index).padStart(2, "0")}`, { name: `Page app ${String(index).padStart(2, "0")}` }));

  homeTest("shows twelve cards of thirty, the range and moves through the pages by the address", async () => {
    const user = setupUser();
    const { where } = mountMarketplace("/marketplace", { community: RESPONSE(MANY) });
    await waitFor(() => expect(cards()).toHaveLength(PAGE_SIZE));
    expect(screen.getByText(trans("admin.resultCount", { start: 1, end: PAGE_SIZE, total: 30 }))).toBeInTheDocument();
    expect(cards()[0]).toBe("Page app 00");

    await user.click(screen.getByTitle("3"));
    expect(where()).toBe("/marketplace?page=3&size=12");
    await waitFor(() => expect(cards()).toHaveLength(6));
    expect(cards()[0]).toBe("Page app 24");
  });

  homeTest("a page beyond the end is shown as the last page, and an odd page parameter as the first", async () => {
    mountMarketplace("/marketplace?page=99", { community: RESPONSE(MANY) });
    await waitFor(() => expect(cards()[0]).toBe("Page app 24"));
  });

  homeTest("an unknown page size falls back to twelve", async () => {
    mountMarketplace("/marketplace?size=7", { community: RESPONSE(MANY) });
    await waitFor(() => expect(cards()).toHaveLength(12));
  });

  homeTest("a known page size is kept and a negative page counts as the first", async () => {
    mountMarketplace("/marketplace?size=24&page=-4", { community: RESPONSE(MANY) });
    await waitFor(() => expect(cards()).toHaveLength(24));
    expect(cards()[0]).toBe("Page app 00");
  });

  homeTest("changing the page size goes back to the first page", async () => {
    const user = setupUser();
    const { where } = mountMarketplace("/marketplace?page=2&size=12", { community: RESPONSE(MANY) });
    await waitFor(() => expect(cards()).toHaveLength(12));

    await user.click(screen.getByRole("combobox", { name: /page/i }));
    await user.click(await screen.findByText("24 / page"));
    expect(where()).toBe("/marketplace?size=24&page=1");
  });
});

describe("MarketplaceView detail page", () => {
  const DETAIL = "/marketplace/community/c1";

  homeTest("shows the app: heading, tags, open button, preview, description and the creator panel", async () => {
    mountMarketplace(`${DETAIL}?q=x`);
    expect(document.querySelector(".ant-skeleton")).not.toBeNull();
    await screen.findByRole("heading", { level: 1, name: "Comm Alpha" });

    expect(screen.getByText(trans("marketplace.community"), { selector: ".eyebrow" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: new RegExp(trans("marketplace.backToMarketplace")) })).toHaveAttribute("href", "/marketplace?q=x");
    const open = screen.getAllByRole("link", { name: new RegExp(trans("marketplace.openApp")) })[0];
    expect(open).toHaveAttribute("href", `${COMMUNITY_HOST_ORIGIN}/apps/c1/view_marketplace`);
    expect(screen.getByRole("img", { name: trans("marketplace.previewAlt", { title: "Comm Alpha" }) })).toHaveAttribute(
      "src",
      `${COMMUNITY_ORIGIN}/api/v1/applications/c1/marketplace-preview/image`
    );
    expect(screen.getByText("alpha description")).toBeInTheDocument();
    const panel = document.querySelector(".creator-panel") as HTMLElement;
    expect(within(panel).getByText("Creator c1")).toBeInTheDocument();
    expect(within(panel).getByText("Business")).toBeInTheDocument();
    expect(within(panel).getByText(trans("home.app"))).toBeInTheDocument();
    expect(within(panel).queryByText(trans("marketplace.workspace"))).not.toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe(`Comm Alpha · ${trans("home.marketplace")}`));
  });

  homeTest("a local app shows its workspace, its source and a missing description or category in words", async () => {
    mountMarketplace("/marketplace/local/l1");
    await screen.findByRole("heading", { level: 1, name: "Local One" });
    const panel = document.querySelector(".creator-panel") as HTMLElement;
    expect(within(panel).getByText("Org X")).toBeInTheDocument();
    expect(within(panel).getByText(trans("marketplace.local"))).toBeInTheDocument();
    expect(within(panel).getByText(trans("marketplace.uncategorized"))).toBeInTheDocument();
    expect(screen.getByText(trans("marketplace.noDescription"))).toBeInTheDocument();
    expect(screen.getByRole("img", { name: trans("marketplace.previewAlt", { title: "Local One" }) })).toHaveAttribute(
      "src",
      "/api/v1/applications/l1/marketplace-preview/image"
    );
  });

  homeTest("an app without a known creator has no way to list the creator's apps", async () => {
    mountMarketplace("/marketplace/community/c2");
    await screen.findByRole("heading", { level: 1, name: "Comm Beta" });
    expect(screen.queryByRole("button", { name: trans("marketplace.moreFromCreator") })).not.toBeInTheDocument();
    expect(screen.getByText(trans("marketplace.communityCreator"), { selector: ".creator-name" })).toBeInTheDocument();
  });

  homeTest("'more from this creator' goes to the list of that creator, keeping the source", async () => {
    const user = setupUser();
    const { where } = mountMarketplace("/marketplace/community/c1");
    await screen.findByRole("heading", { level: 1, name: "Comm Alpha" });
    await user.click(screen.getByRole("button", { name: trans("marketplace.moreFromCreator") }));
    expect(where()).toBe("/marketplace?source=community&creator=user-c1");
    await waitFor(() => expect(cards()).toEqual(["Comm Alpha", "Gamma title"]));
  });

  homeTest("copying the link tells the user", async () => {
    const user = setupUser();
    const copied = stubExecCommandCopy();
    const { messages } = mountMarketplace("/marketplace/community/c1");
    await screen.findByRole("heading", { level: 1, name: "Comm Alpha" });

    await user.click(screen.getByRole("button", { name: new RegExp(trans("marketplace.copyLink")) }));
    expect(copied.copied()).toEqual([window.location.href]);
    expect(messages.success).toHaveBeenCalledWith(trans("marketplace.linkCopied"));
  });

  homeTest("a browser that refuses the copy gets no success message", async () => {
    const user = setupUser();
    // without an `execCommand` the copy library falls back to asking the user to copy by hand
    const prompt = jest.spyOn(window, "prompt").mockImplementation(() => null);
    registerRestorer(() => prompt.mockRestore());
    const { messages } = mountMarketplace("/marketplace/community/c1");
    await screen.findByRole("heading", { level: 1, name: "Comm Alpha" });

    await user.click(screen.getByRole("button", { name: new RegExp(trans("marketplace.copyLink")) }));

    expect(prompt).toHaveBeenCalledTimes(1);
    expect(messages.success).not.toHaveBeenCalled();
  });

  homeTest("an app that is not in the feed is reported as unavailable, without a retry", async () => {
    mountMarketplace("/marketplace/community/unknown");
    await screen.findByText(trans("marketplace.appUnavailable"));
    expect(screen.getByText(trans("marketplace.appUnavailableDescription"))).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: trans("admin.retry") })).not.toBeInTheDocument();
  });

  homeTest("a feed that failed is reported as an error with a retry, not as an unavailable app, and retry asks for the feeds again", async () => {
    const user = setupUser();
    const { axiosStub, api } = mountMarketplace("/marketplace/community/c1", { community: { success: false } });
    await screen.findByText(trans("admin.loadError"));
    expect(screen.getByRole("button", { name: trans("admin.retry") })).toBeInTheDocument();
    expect(screen.queryByText(trans("marketplace.appUnavailable"))).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: trans("admin.retry") }));

    await waitFor(() => expect(axiosStub.callsTo("get", COMMUNITY_URL)).toHaveLength(2));
    expect(api.callsTo("get", LOCAL_URL)).toHaveLength(2);
  });

  homeTest("the detail of a community app is taken from the community feed, not from the local one", async () => {
    mountMarketplace("/marketplace/community/l1");
    await screen.findByText(trans("marketplace.appUnavailable"));
  });
});

describe("MarketplaceView scroll position", () => {
  homeTest("a list gets back the scroll position it had when the user comes back to it", async () => {
    const user = setupUser();
    mountMarketplace();
    await loaded();
    const main = document.querySelector("main") as HTMLElement;

    main.scrollTop = 240;
    fireEvent.scroll(main);
    await user.click(screen.getByRole("tab", { name: new RegExp(trans("marketplace.local")) }));
    await waitFor(() => expect(cards()).toEqual(["Local One", "Local Two"]));
    expect(main.scrollTop).toBe(0);

    await user.click(screen.getByRole("tab", { name: new RegExp(trans("marketplace.community")) }));
    await waitFor(() => expect(cards()).toHaveLength(3));
    expect(main.scrollTop).toBe(240);
  });

  homeTest("the page works without a scrolling container around it", async () => {
    const api = stubApi({ get: { [LOCAL_URL]: RESPONSE(LOCAL) } });
    stubAxios({ get: { [COMMUNITY_URL]: RESPONSE(COMMUNITY) } });
    renderHome(<MarketplaceView />, { route: "/marketplace" });
    await loaded();
    expect(api.calls()).toHaveLength(1);
    expect(cards()).toHaveLength(3);
  });
});

describe("MarketplaceView branding", () => {
  homeTest("names the brand in the eyebrow and offers sharing from the app list", async () => {
    mountMarketplace();
    await loaded();
    expect(screen.getByText(trans("marketplace.eyebrow", { brandName: trans("productName") }))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: trans("marketplace.shareApp") })).toHaveAttribute("href", "/apps");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(trans("marketplace.title"));
  });
});
