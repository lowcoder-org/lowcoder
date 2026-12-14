import type { APIRequestContext, Page } from "@playwright/test";
import { createApp, editAppRaw, recycleApp, type RegisteredUser } from "../../src/api/client";
import { API_PATHS } from "../../src/constants";
import { appDsl } from "../../src/dsl/builders";
import { expect, test } from "../../src/fixtures";
import { expectCountStays } from "../../src/logic/helpers";
import { AppListPage } from "../../src/pages/AppListPage";

/**
 * What the app list shows, sorts by and searches for an app that has a title (App Settings > Title), and how the list
 * view keeps and applies its view and sort (#887).
 */
const EXPRESSION_TITLE = '{{"Runtime title"}}';
/** The rename dialog's warning (`home.titleUpdateWarning`). */
const TITLE_WARNING = "The card displays the app title. Changing the app name will not update the card view.";
/** Below the 500 px at which the client shows cards whatever the stored view is (`checkIsMobile`, `util/commonUtils.ts`). */
const NARROW_VIEWPORT = { width: 480, height: 800 };
/** The rows of one page of the app list (`useAdminPagination.ts`). */
const LIST_PAGE_SIZE = 10;
/** One more app than a page holds, so a second page exists. */
const PAGED_APP_COUNT = LIST_PAGE_SIZE + 1;

/** A per-test suffix, so a failure names the app and tests do not see each other's apps. */
const marker = (): string => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

/** An app that is never published, so the list reads its title from the editing DSL. */
async function seed(request: APIRequestContext, user: RegisteredUser, name: string, title?: string): Promise<string> {
  const dsl = title === undefined ? appDsl([]) : { ...appDsl([]), settings: { title } };
  return (await createApp(request, { orgId: user.orgId, name, dsl })).appId;
}

async function openList(page: Page): Promise<AppListPage> {
  const list = new AppListPage(page);
  await list.open();
  return list;
}

/**
 * Three apps whose names differ in the case of their initial, listed in the arrival order `mdl`, `Users`, `Data`, and a
 * reader of the rows' order. Reading an app records its view time, and the server lists the newest view first.
 */
async function seedMixedCase(page: Page, user: RegisteredUser) {
  const m = marker();
  const data = await seed(page.request, user, `Data ${m}`);
  const mdl = await seed(page.request, user, `mdl ${m}`);
  const users = await seed(page.request, user, `Users ${m}`);
  for (const appId of [data, users, mdl]) {
    await editAppRaw(page.request, appId);
  }
  const list = await openList(page);
  await list.showListView();
  const mine = async () => (await list.listRowKeys()).filter((key) => [data, mdl, users].includes(key));
  await expect.poll(mine, { message: "control: the order before sorting" }).toEqual([mdl, users, data]);
  return { list, mine, sorted: [data, mdl, users] };
}

test("an app whose title is an expression is listed by its name", async ({ page, apiUser }) => {
  const name = `Expr ${marker()}`;
  await seed(page.request, apiUser, name, EXPRESSION_TITLE);
  const list = await openList(page);

  for (const view of ["card", "list"]) {
    if (view === "list") await list.showListView();
    await expect(list.appNamed(name), `${view} view: listed by its name`).toHaveCount(1);
    await expectCountStays(page, page.getByText(EXPRESSION_TITLE), 0, `${view} view: the raw expression is not shown`);
  }
});

test("an app with a plain title is listed by its title", async ({ page, apiUser }) => {
  const m = marker();
  await seed(page.request, apiUser, `Plain name ${m}`, `Plain title ${m}`);
  const list = await openList(page);

  for (const view of ["card", "list"]) {
    if (view === "list") await list.showListView();
    await expect(list.appNamed(`Plain title ${m}`), `${view} view: listed by its title`).toHaveCount(1);
    await expectCountStays(page, list.appNamed(`Plain name ${m}`), 0, `${view} view: the name is not shown beside it`);
  }
});

test("the list view sorted by name lists the displayed texts in order", async ({ page, apiUser }) => {
  const m = marker();
  const a = await seed(page.request, apiUser, `A ${m}`, `Z title ${m}`);
  const b = await seed(page.request, apiUser, `Z ${m}`, `A title ${m}`);
  const c = await seed(page.request, apiUser, `M ${m}`, EXPRESSION_TITLE);
  // reading an app records its view time, and the server lists the newest view first: this fixes the arrival order A, B, C
  for (const appId of [c, b, a]) {
    await editAppRaw(page.request, appId);
  }
  const list = await openList(page);
  await list.showListView();
  const mine = async () => (await list.listRowKeys()).filter((key) => [a, b, c].includes(key));
  await expect.poll(mine, { message: "control: the order before sorting" }).toEqual([a, b, c]);

  await list.nameHeader.click();

  await expect.poll(mine, { message: "the rows in the order of the displayed texts" }).toEqual([b, c, a]);
  await expect(list.listNameCell(b)).toHaveText(`A title ${m}`);
  await expect(list.listNameCell(c)).toHaveText(`M ${m}`);
  await expect(list.listNameCell(a)).toHaveText(`Z title ${m}`);
});

test("the app list search finds an app by its plain title", async ({ page, apiUser }) => {
  const m = marker();
  await seed(page.request, apiUser, `Alpha ${m}`, `Plain title ${m}`);
  await seed(page.request, apiUser, `Beta ${m}`);
  const list = await openList(page);
  await list.search(`Alpha ${m}`);
  await expect(list.appNamed(`Plain title ${m}`), "control: the name still matches").toHaveCount(1);

  await list.search(`Plain title ${m}`);

  await expect(list.appNamed(`Plain title ${m}`), "found by its title").toHaveCount(1);
  await expectCountStays(page, list.appNamed(`Beta ${m}`), 0, "the other app is filtered out");
});

test("the app list search ignores the text of an expression title", async ({ page, apiUser }) => {
  const m = marker();
  await seed(page.request, apiUser, `Gamma ${m}`, `{{"Hidden ${m}"}}`);
  const list = await openList(page);
  await list.search(`Gamma ${m}`);
  // the card of such an app is not asserted by its text: what it shows is the subject of the first test
  await expect.poll(() => page.getByText(m).count(), { message: "control: found by its name" }).toBeGreaterThan(0);

  await list.search(`Hidden ${m}`);

  await expectCountStays(page, page.getByText(m), 0, "the expression's text finds nothing");
});

test("the rename dialog warns about the title only when the card shows it", async ({ page, apiUser }) => {
  const m = marker();
  await seed(page.request, apiUser, `S ${m}`, `S title ${m}`);
  await seed(page.request, apiUser, `T ${m}`, EXPRESSION_TITLE);
  const list = await openList(page);
  const dialog = page.getByRole("dialog").filter({ hasText: "Update Application Name" });
  await list.chooseFromMenu(`S title ${m}`, "Rename app");
  await expect(dialog.getByText(TITLE_WARNING), "control: a plain title warns").toBeVisible();
  // reloading the list dismisses the dialog; it has no named close button
  await list.open();
  await expect(dialog, "control: closed").toBeHidden();

  await expect(list.appNamed(`T ${m}`), "the card shows the name").toHaveCount(1);
  await list.chooseFromMenu(`T ${m}`, "Rename app");

  await expect(dialog).toBeVisible();
  await expectCountStays(page, page.getByText(TITLE_WARNING), 0, "no warning for an expression title");
  expect(await dialog.locator("input").evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value)), "no field shows the expression").not.toContain(EXPRESSION_TITLE);
  await list.confirmName(`T2 ${m}`, "Finish");
  await expect(list.appNamed(`T2 ${m}`), "the card shows the new name").toHaveCount(1);
});

test("the trash search still matches the name only", async ({ page, apiUser }) => {
  const m = marker();
  const appId = await seed(page.request, apiUser, `Trash name ${m}`, `Trash title ${m}`);
  await recycleApp(page.request, appId);
  const list = new AppListPage(page);
  await list.openTrash();
  await list.search(`Trash name ${m}`, API_PATHS.APPLICATION_LIST);
  await expect(list.appNamed(`Trash name ${m}`), "control: the trash shows the name").toHaveCount(1);

  await list.search(`Trash title ${m}`, API_PATHS.APPLICATION_LIST);

  await expectCountStays(page, list.appNamed(`Trash name ${m}`), 0, "the title finds nothing in the trash");
});

test(
  "the list view orders names without regard to case",
  { annotation: { type: "defect", description: "D-120" } },
  async ({ page, apiUser }) => {
    const { list, mine, sorted } = await seedMixedCase(page, apiUser);

    await list.nameHeader.click();

    await expect.poll(mine, { message: "Data, mdl, Users" }).toEqual(sorted);
  },
);

test(
  "the list view keeps its sort after a reload",
  { annotation: { type: "defect", description: "D-120" } },
  async ({ page, apiUser }) => {
    const { list, mine, sorted } = await seedMixedCase(page, apiUser);
    await expect(list.nameHeader, "control: not sorted yet").not.toHaveAttribute("aria-sort", /./);
    await list.nameHeader.click();
    await expect(list.nameHeader, "control: sorted").toHaveAttribute("aria-sort", "ascending");

    await list.open();

    await expect(list.nameHeader, "the header still shows the sort").toHaveAttribute("aria-sort", "ascending");
    await expect.poll(mine, { message: "the rows are still sorted" }).toEqual(sorted);
  },
);

test("the list view is kept after a reload", async ({ page, apiUser }) => {
  await seed(page.request, apiUser, `Kept ${marker()}`);
  const list = await openList(page);
  await expect(page.getByTitle("List view", { exact: true }), "control: the view switch is shown").toBeVisible();
  await expect(list.nameHeader, "control: cards before the switch").toHaveCount(0);
  await list.showListView();

  await list.open();

  await expect(list.nameHeader).toBeVisible();
});

test(
  "a narrow window does not replace the stored view",
  { annotation: { type: "defect", description: "D-120" } },
  async ({ page, apiUser }) => {
    const name = `Narrow ${marker()}`;
    await seed(page.request, apiUser, name);
    const list = await openList(page);
    await list.showListView();
    await expect(list.nameHeader, "control: the table").toBeVisible();
    const wide = page.viewportSize()!;

    await page.setViewportSize(NARROW_VIEWPORT);
    await list.open();
    await expect(list.appNamed(name), "the narrow page has listed the app").toBeVisible();
    await expect(list.nameHeader, "control: a narrow window shows cards").toHaveCount(0);
    await page.setViewportSize(wide);
    await list.open();

    await expect(list.nameHeader, "the table again").toBeVisible();
  },
);

test(
  "the list view sorted by name orders the whole list, not one page",
  { annotation: { type: "defect", description: "D-122" } },
  async ({ page, apiUser }) => {
    const m = marker();
    // the third name is lower-case: a comparison by code points would put it after all the others
    const ids: string[] = [];
    for (let number = 1; number <= PAGED_APP_COUNT; number++) {
      ids.push(await seed(page.request, apiUser, `${number === 3 ? "s" : "S"}${m} ${number}`));
    }
    // read in ascending number order, so the list starts with the newest view: 11 first, 1 last
    for (const appId of ids) {
      await editAppRaw(page.request, appId);
    }
    const list = await openList(page);
    await list.showListView();
    const rows = () => list.listRowKeys();
    await expect.poll(rows, { message: "control: page 1 before sorting" }).toEqual([...ids].reverse().slice(0, LIST_PAGE_SIZE));
    await list.openListPage(2);
    await expect.poll(rows, { message: "control: page 2 before sorting" }).toEqual([ids[0]]);
    await list.openListPage(1);

    await list.nameHeader.click();

    await expect.poll(rows, { message: "page 1 holds 1 to 10 of the whole list" }).toEqual(ids.slice(0, LIST_PAGE_SIZE));
    await expect(list.nameHeader).toHaveAttribute("aria-sort", "ascending");
    await list.openListPage(2);
    await expect.poll(rows, { message: "page 2 holds 11 alone" }).toEqual([ids[LIST_PAGE_SIZE]]);
    await expect(list.nameHeader, "page 2 keeps the sort").toHaveAttribute("aria-sort", "ascending");
  },
);
