import { API_PATHS, UI_PATHS } from "../../src/constants";
import { expect, test } from "../../src/fixtures";
import { MarketplacePage } from "../../src/pages/MarketplacePage";

/** The marketplace page object against a stub page served on the app's origin. */
const DEBOUNCE_MS = 100;
const STUB = `<input type="search" aria-label="Search apps, ideas or creators">
<article class="marketplace-card"><a class="title-link">Second (x)</a></article>
<article class="marketplace-card"><a class="title-link">First</a></article>
<script>
  fetch("${API_PATHS.MARKETPLACE_APPS}");
  document.querySelector("input").addEventListener("input", (event) => {
    const value = event.target.value;
    setTimeout(() => history.replaceState(null, "", "?source=local&q=" + value.slice(0, -1)), ${DEBOUNCE_MS});
    setTimeout(() => history.replaceState(null, "", "?source=local&q=" + value), ${2 * DEBOUNCE_MS});
  });
</script>`;

test.describe("MarketplacePage", () => {
  test("open waits for the feed, search for its own text in the URL, and the cards are read in page order", async ({ page }) => {
    let answered = false;
    await page.route(`**${API_PATHS.MARKETPLACE_APPS}`, async (route) => {
      await route.fulfill({ contentType: "application/json", body: "{}" });
      answered = true;
    });
    await page.route(`**${UI_PATHS.MARKETPLACE}?**`, (route) => route.fulfill({ contentType: "text/html", body: STUB }));
    const market = new MarketplacePage(page);

    await market.open({ q: "x" });
    expect(answered, "the feed was answered").toBe(true);
    expect(new URL(page.url()).search).toBe("?source=local&q=x");

    await market.search("abc");

    expect(new URL(page.url()).searchParams.get("q")).toBe("abc");
    await expect(market.cards).toHaveCount(2);
    await expect(market.titleLinks).toHaveText(["Second (x)", "First"]);
    await expect(market.cardTitled("Second (x)")).toHaveCount(1);
    await expect(market.cardTitled("Second")).toHaveCount(0);
  });

  test("noResults and detailHeading find their elements", async ({ page }) => {
    await page.setContent("<h1>Heading</h1><h2>other</h2><p>No matches. Try another search or clear your filters.</p>");
    const market = new MarketplacePage(page);

    await expect(market.detailHeading).toHaveText("Heading");
    await expect(market.noResults).toHaveCount(1);
  });
});
