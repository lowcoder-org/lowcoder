import type { APIRequestContext, Page } from "@playwright/test";
import { createApp, editAppRaw, recycleApp, type RegisteredUser } from "../../src/api/client";
import { API_PATHS } from "../../src/constants";
import { appDsl } from "../../src/dsl/builders";
import { expect, test } from "../../src/fixtures";
import { expectCountStays } from "../../src/logic/helpers";
import { AppListPage } from "../../src/pages/AppListPage";

/** What the app list shows, sorts by and searches for an app that has a title (App Settings > Title). */
const EXPRESSION_TITLE = '{{"Runtime title"}}';
/** The rename dialog's warning (`home.titleUpdateWarning`). */
const TITLE_WARNING = "The card displays the app title. Changing the app name will not update the card view.";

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
