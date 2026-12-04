import { createApp, getAppDsl } from "../../src/api/client";
import {
  applicationPath,
  BUTTON_COMP_TYPE,
  BUTTON_SEARCH_TEXT,
  DROP_TARGET,
  EDITOR_SAVE_RETRY_NOTICE,
  EDITOR_SAVE_THROTTLE_MS,
  SAVE_FAILURE_STATUS,
  SAVE_POLL_TIMEOUT_MS,
} from "../../src/constants";
import { expect, test } from "../../src/fixtures";
import { EditorPage } from "../../src/pages/EditorPage";

const HTTP_PUT = "PUT";

/**
 * The editor sends the app with a PUT to the application's own path (`updateApplication`,
 * `client/packages/lowcoder/src/api/applicationApi.ts`), and sends a save that failed again until it succeeds
 * (`saveEditingDslSaga`).
 */
test("opening the editor saves nothing", async ({ page, apiUser }) => {
  const { appId } = await createApp(page.request, { orgId: apiUser.orgId, name: "e2e-open-saves-nothing" });
  let puts = 0;
  page.on("request", (request) => {
    if (request.method() === HTTP_PUT && new URL(request.url()).pathname === applicationPath(appId)) {
      puts += 1;
    }
  });
  const editor = new EditorPage(page);

  await editor.open(appId);
  // two throttle periods: a change that the editor held back at opening would have been sent by then
  await page.waitForTimeout(2 * EDITOR_SAVE_THROTTLE_MS);

  expect(puts, "PUT requests of the application after opening it").toBe(0);
});

test("a save that fails is sent again and the editor shows it until it succeeds", async ({ page, apiUser }) => {
  const { appId } = await createApp(page.request, { orgId: apiUser.orgId, name: "e2e-save-retry" });
  let failing = true;
  let failedPuts = 0;
  // a predicate on the path: the editor's save carries query parameters, which a `**<path>` glob does not match
  await page.route((url) => url.pathname === applicationPath(appId), (route) => {
    if (route.request().method() !== HTTP_PUT) {
      return route.fallback();
    }
    if (failing) {
      failedPuts += 1;
      return route.fulfill({ status: SAVE_FAILURE_STATUS, contentType: "application/json", body: "{}" });
    }
    return route.fallback();
  });
  const editor = new EditorPage(page);
  await editor.open(appId);

  await editor.dragFromInsertPanel(BUTTON_COMP_TYPE, BUTTON_SEARCH_TEXT, DROP_TARGET);
  await expect(editor.canvasItems(BUTTON_COMP_TYPE)).toHaveCount(1);

  await expect.poll(() => failedPuts, { message: "control: the save was sent and answered with a failure" }).toBeGreaterThan(0);
  await expect(page.getByText(EDITOR_SAVE_RETRY_NOTICE), "the editor shows that the change is not saved").toBeVisible();
  expect(JSON.stringify((await getAppDsl(page.request, appId)).applicationDSL), "control: nothing was saved yet").not.toContain(
    `"compType":"${BUTTON_COMP_TYPE}"`
  );

  failing = false;

  await expect
    .poll(async () => JSON.stringify((await getAppDsl(page.request, appId)).applicationDSL), {
      timeout: SAVE_POLL_TIMEOUT_MS,
      message: "the change was sent again and is saved",
    })
    .toContain(`"compType":"${BUTTON_COMP_TYPE}"`);
  await expect(page.getByText(EDITOR_SAVE_RETRY_NOTICE), "the notice is gone once the save succeeded").toBeHidden();
});
