import "@testing-library/jest-dom";
import { act, screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { installNewsTransport } from "test/home/newsTransport.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { homeTest, renderHome, spyWindowOpen } from "test/home/home.test.helpers";
import { NewsLayout } from "./NewsLayout";
import { NewsView } from "./NewsView";

const RELEASES_PATH = "webhook/secure/get-github-releases";
const VIDEOS_PATH = "webhook/secure/get-youtube-videos";
const BLOG_PATH = "webhook/secure/get-hubspot-content";

const VIDEO = {
  id: { videoId: "vid-1" },
  snippet: { title: "Intro video", description: "learn the basics", thumbnails: { high: { url: "https://img.example/1.jpg" } } },
};
const RELEASE = { tag_name: "v2.7.0", name: "Spring", html_url: "https://example.org/r/1", published_at: "2026-03-04T10:00:00Z", body: "line one\r\nline two" };

let news: ReturnType<typeof installNewsTransport>;
const requestsFor = (path: string) => news.forPath(path);
const lastFor = (path: string) => news.last(path);
const answerWith = (path: string, key: string, items: unknown[]) => act(() => lastFor(path).resolve({ data: [{ [key]: items }] }));
const failWith = (path: string) => act(() => lastFor(path).reject(new Error("down")));

// the console stays silenced across the teardown of each test: the requests still open at the end are rejected there (shared
// restorer) and the module logs while handling that rejection, a few microtasks later
let consoleSpies: jest.SpyInstance[] = [];
beforeAll(() => {
  consoleSpies = [jest.spyOn(console, "warn").mockImplementation(() => undefined), jest.spyOn(console, "error").mockImplementation(() => undefined)];
});
afterAll(() => consoleSpies.forEach((spy) => spy.mockRestore()));

beforeEach(() => {
  news = installNewsTransport();
});

afterEach(async () => {
  await act(async () => {}); // lets the rejection handlers of the requests ended by the teardown run while the spies are active
});

describe("NewsLayout", () => {
  homeTest("asks the release and the video webhook once each, and never the blog one, while it shows loading placeholders", () => {
    renderHome(<NewsLayout />);
    expect(requestsFor(RELEASES_PATH)).toHaveLength(1);
    expect(requestsFor(VIDEOS_PATH)).toHaveLength(1);
    expect(requestsFor(BLOG_PATH)).toHaveLength(0);
    expect(document.querySelectorAll(".ant-skeleton")).toHaveLength(2);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(trans("home.news"));
    expect(screen.getByText(trans("admin.newsDescription", { brandName: trans("productName") }))).toBeInTheDocument();
    expect(screen.queryByText(trans("admin.blogPosts"))).not.toBeInTheDocument();
  });

  homeTest("shows the videos as cards that open the video in a new tab by click and by Enter", async () => {
    const open = spyWindowOpen();
    const user = setupUser();
    renderHome(<NewsLayout />);
    answerWith(VIDEOS_PATH, "youtube", [VIDEO]);

    const card = await screen.findByRole("link", { name: "Intro video" });
    expect(within(card).getByText("learn the basics")).toBeInTheDocument();
    expect(within(card).getByRole("img", { name: "Intro video" })).toHaveAttribute("src", "https://img.example/1.jpg");
    expect(document.querySelectorAll(".ant-skeleton")).toHaveLength(1);

    await user.click(card);
    expect(open).toHaveBeenLastCalledWith("https://www.youtube.com/watch?v=vid-1", "_blank", "noopener,noreferrer");
    card.focus();
    await user.keyboard("{Enter}");
    expect(open).toHaveBeenCalledTimes(2);
    await user.keyboard(" ");
    expect(open).toHaveBeenCalledTimes(2);
  });

  homeTest("shows each release with its tag and name, its date and the notes with line breaks, and a link to it", async () => {
    renderHome(<NewsLayout />);
    answerWith(RELEASES_PATH, "github", [RELEASE]);

    await screen.findByText("v2.7.0 (Spring)");
    const card = screen.getByText("v2.7.0 (Spring)").closest(".ant-card") as HTMLElement;
    expect(within(card).getByRole("link", { name: "View" })).toHaveAttribute("href", "https://example.org/r/1");
    expect(within(card).getByText(/^(3\/4\/2026|4\/3\/2026|4\.3\.2026|2026-03-04)$/)).toBeInTheDocument();
    expect(card.querySelector("span br")).not.toBeNull();
    expect(card).toHaveTextContent("line oneline two");
  });

  homeTest("names the brand of the workspace in the description when it has its own", () => {
    renderHome(<NewsLayout />, {
      state: { ui: { enterprise: { workspaceBranding: { orgId: "org-1", config_set: { standardTitle: "Acme Studio" } } } } } as never,
    });
    expect(screen.getByText(trans("admin.newsDescription", { brandName: "Acme Studio" }))).toBeInTheDocument();
  });

  homeTest("links to the channel and to all the releases", () => {
    renderHome(<NewsLayout />);
    expect(screen.getByRole("link", { name: /Visit YouTube Channel/ })).toHaveAttribute("href", "https://www.youtube.com/@Lowcoder_cloud");
    expect(screen.getByRole("link", { name: /View all GitHub Releases/ })).toHaveAttribute("href", "https://github.com/lowcoder-org/lowcoder/releases");
  });

  homeTest("a feed without entries shows an empty placeholder for that feed only", async () => {
    renderHome(<NewsLayout />);
    answerWith(VIDEOS_PATH, "youtube", []);
    await waitFor(() => expect(document.querySelectorAll(".ant-empty")).toHaveLength(1));
    expect(document.querySelectorAll(".ant-skeleton")).toHaveLength(1);
  });

  homeTest("one failing feed shows its retry banner while the other keeps its content, and retry asks that feed again", async () => {
    const user = setupUser();
    renderHome(<NewsLayout />);
    failWith(RELEASES_PATH);
    answerWith(VIDEOS_PATH, "youtube", [VIDEO]);

    await screen.findByText(trans("admin.loadError"));
    expect(screen.getByRole("link", { name: "Intro video" })).toBeInTheDocument();
    expect(requestsFor(VIDEOS_PATH)).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: trans("admin.retry") }));
    expect(requestsFor(RELEASES_PATH)).toHaveLength(2);
    expect(requestsFor(VIDEOS_PATH)).toHaveLength(1);
    answerWith(RELEASES_PATH, "github", [RELEASE]);

    await screen.findByText("v2.7.0 (Spring)");
    expect(screen.queryByText(trans("admin.loadError"))).not.toBeInTheDocument();
  });
});

describe("NewsView", () => {
  homeTest("titles the tab with the product and the news and shows the layout", async () => {
    renderHome(<NewsView />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(trans("home.news"));
    await waitFor(() => expect(document.title).toBe(`${trans("productName")} ${trans("home.news")}`));
  });
});
