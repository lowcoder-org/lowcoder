import type { Locator, Page } from "@playwright/test";
import { API_PATHS, UI_PATHS } from "../constants";

/** The marketplace list at /marketplace, of the instance's own feed (`source=local`). */
export class MarketplacePage {
  constructor(private readonly page: Page) {}

  /** Opens the local feed with the given URL filters and returns once the feed is answered. */
  async open(filters: Record<string, string> = {}): Promise<void> {
    const answered = this.page.waitForResponse((response) => new URL(response.url()).pathname === API_PATHS.MARKETPLACE_APPS);
    await this.page.goto(`${UI_PATHS.MARKETPLACE}?${new URLSearchParams({ source: "local", ...filters }).toString()}`);
    await answered;
  }

  /** The app cards (the view's own class; a card has no test id). */
  get cards(): Locator {
    return this.page.locator("article.marketplace-card");
  }

  /** The title links of the cards, in page order. */
  get titleLinks(): Locator {
    return this.page.locator("article.marketplace-card .title-link");
  }

  /** The card title that reads exactly `title`. */
  cardTitled(title: string): Locator {
    return this.titleLinks.filter({ hasText: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) });
  }

  /** Types into the search box and returns once the URL carries the text (the page writes it after a pause). */
  async search(text: string): Promise<void> {
    await this.page.getByRole("textbox", { name: "Search apps, ideas or creators" }).or(this.page.getByRole("searchbox", { name: "Search apps, ideas or creators" })).fill(text);
    await this.page.waitForURL((url) => url.searchParams.get("q") === text);
  }

  /** What a filtered list shows when nothing matches. */
  get noResults(): Locator {
    return this.page.getByText("No matches. Try another search or clear your filters.", { exact: true });
  }

  /** The heading of an app's detail page. */
  get detailHeading(): Locator {
    return this.page.getByRole("heading", { level: 1 });
  }
}
