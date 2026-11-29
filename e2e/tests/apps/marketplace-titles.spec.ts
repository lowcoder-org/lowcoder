import type { APIRequestContext } from "@playwright/test";
import { createApp, publishApp, setPublicToAll, setPublicToMarketplace, type RegisteredUser } from "../../src/api/client";
import { UI_PATHS } from "../../src/constants";
import { appDsl } from "../../src/dsl/builders";
import { expect, test } from "../../src/fixtures";
import { expectCountStays } from "../../src/logic/helpers";
import { MarketplacePage } from "../../src/pages/MarketplacePage";

/**
 * Titles in the marketplace. Its list is shared by every user of the stack, so each test filters by its own marker and
 * takes its apps out of the marketplace again.
 */
const marker = (): string => `mk${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

/** Publishes an app with this title into the marketplace, runs `use`, and takes every app out again. */
async function withMarketplaceApps(
  request: APIRequestContext,
  user: RegisteredUser,
  apps: { name: string; title: string }[],
  use: (appIds: string[]) => Promise<void>,
): Promise<void> {
  const listed: string[] = [];
  try {
    for (const { name, title } of apps) {
      const { appId } = await createApp(request, { orgId: user.orgId, name, dsl: { ...appDsl([]), settings: { title } } });
      await publishApp(request, appId);
      await setPublicToAll(request, appId, true);
      await setPublicToMarketplace(request, appId, true);
      listed.push(appId);
    }
    await use(listed);
  } finally {
    for (const appId of listed) {
      await setPublicToMarketplace(request, appId, false);
    }
  }
}

test("a marketplace app whose title is an expression is listed by its name", async ({ page, apiUser }) => {
  const m = marker();
  const title = `{{"Runtime ${m}"}}`;
  await withMarketplaceApps(page.request, apiUser, [{ name: `Gamma ${m}`, title }], async () => {
    const market = new MarketplacePage(page);
    for (const view of ["card", "list"]) {
      await market.open(view === "list" ? { q: m, view } : { q: m });
      await expect(market.cards, `${view} view, control: the app is listed`).toHaveCount(1);
      await expect(market.cardTitled(`Gamma ${m}`), `${view} view: by its name`).toHaveCount(1);
      await expectCountStays(page, page.getByText(title), 0, `${view} view: the raw expression is not shown`);
    }
  });
});

test("the detail page of such an app is headed by its name", async ({ page, apiUser }) => {
  const m = marker();
  await withMarketplaceApps(page.request, apiUser, [{ name: `Gamma ${m}`, title: `{{"Runtime ${m}"}}` }], async ([appId]) => {
    await page.goto(`${UI_PATHS.MARKETPLACE}/local/${appId}?source=local`);

    const market = new MarketplacePage(page);
    await expect(market.detailHeading, "the heading").toHaveText(`Gamma ${m}`);
    await expect(page, "the page title").toHaveTitle(new RegExp(`^Gamma ${m}`));
  });
});

test("a marketplace app with a plain title is listed by its title", async ({ page, apiUser }) => {
  const m = marker();
  await withMarketplaceApps(page.request, apiUser, [{ name: `Plain name ${m}`, title: `Plain title ${m}` }], async () => {
    const market = new MarketplacePage(page);
    for (const view of ["card", "list"]) {
      await market.open(view === "list" ? { q: m, view } : { q: m });
      await expect(market.cardTitled(`Plain title ${m}`), `${view} view: by its title`).toHaveCount(1);
      await expectCountStays(page, market.cardTitled(`Plain name ${m}`), 0, `${view} view: the name is not shown beside a plain title`);
    }
  });
});

test("the marketplace sorts by the displayed text", async ({ page, apiUser }) => {
  const m = marker();
  const apps = [
    { name: `A ${m}`, title: `Z title ${m}` },
    { name: `Z ${m}`, title: `B title ${m}` },
    { name: `M ${m}`, title: `0 {{"x"}} ${m}` },
  ];
  await withMarketplaceApps(page.request, apiUser, apps, async () => {
    const market = new MarketplacePage(page);

    await market.open({ q: m });

    await expect(market.cards, "control: the three apps").toHaveCount(3);
    await expect(market.titleLinks, "in the order of the displayed texts").toHaveText([`B title ${m}`, `M ${m}`, `Z title ${m}`]);
  });
});

test("the marketplace search ignores the text of an expression title", async ({ page, apiUser }) => {
  const m = marker();
  await withMarketplaceApps(page.request, apiUser, [{ name: `Delta ${m}`, title: `{{"hidden${m}"}}` }], async () => {
    const market = new MarketplacePage(page);
    await market.open({ q: m });
    await expect(market.cards, "control: the app is listed").toHaveCount(1);

    await market.open({ q: `hidden${m}` });

    await expect(market.noResults, "the expression's text finds nothing").toBeVisible();
    await expectCountStays(page, market.cards, 0, "no card for the expression's text");
  });
});

test("the marketplace search box finds an app by its plain title and by its name", async ({ page, apiUser }) => {
  const m = marker();
  await withMarketplaceApps(page.request, apiUser, [{ name: `Alpha${m}`, title: `Orchid${m}` }], async () => {
    const market = new MarketplacePage(page);
    await market.open();

    await market.search(`orchid${m}`);
    await expect(market.cardTitled(`Orchid${m}`), "by its title").toHaveCount(1);
    await market.search(`alpha${m}`);

    await expect(market.cardTitled(`Orchid${m}`), "by its name").toHaveCount(1);
  });
});
