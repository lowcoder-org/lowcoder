import type { Request } from "@playwright/test";
import { createApp, getAppDsl } from "../../src/api/client";
import {
  applicationPath,
  BUTTON_COMP_TYPE,
  BUTTON_SEARCH_TEXT,
  DROP_TARGET,
  EDITING_DSL_OUTDATED_CODE,
  EDITING_DSL_OUTDATED_STATUS,
  EDITING_DSL_SEQUENCE_PARAM,
  SAVE_POLL_TIMEOUT_MS,
} from "../../src/constants";
import { expect, test } from "../../src/fixtures";
import { EditorPage } from "../../src/pages/EditorPage";

const HTTP_PUT = "PUT";
/** Where the second button is dropped, away from the first (`DROP_TARGET`), so that the drop lands on the canvas. */
const SECOND_DROP_TARGET = { x: 360, y: 160 } as const;
const TWO_BUTTONS = 2;

function buttonsIn(applicationDSL: unknown): number {
  return JSON.stringify(applicationDSL).split(`"compType":"${BUTTON_COMP_TYPE}"`).length - 1;
}

/**
 * Each save of the editor carries the number of the save within its page load (`nextEditingDslSaveMarker`,
 * `client/packages/lowcoder/src/api/applicationApi.ts`); the server refuses a save older than one it holds from the same
 * page load. The late commit of an older request is made by sending the held request again after a newer save landed.
 */
test("an older save that reaches the server after a newer one does not overwrite it", async ({ page, apiUser }) => {
  const { appId } = await createApp(page.request, { orgId: apiUser.orgId, name: "e2e-save-order" });
  let held: Request | undefined;
  await page.route((url) => url.pathname === applicationPath(appId), (route) => {
    if (route.request().method() !== HTTP_PUT) {
      return route.fallback();
    }
    if (!held) {
      // the save the client gives up on: it never reaches the server here, and is replayed below
      held = route.request();
      return route.abort("failed");
    }
    return route.fallback();
  });
  const editor = new EditorPage(page);
  await editor.open(appId);

  await editor.dragFromInsertPanel(BUTTON_COMP_TYPE, BUTTON_SEARCH_TEXT, DROP_TARGET);
  await expect.poll(() => held !== undefined, { message: "control: the first save was sent and held back" }).toBe(true);
  await editor.dragFromInsertPanel(BUTTON_COMP_TYPE, BUTTON_SEARCH_TEXT, SECOND_DROP_TARGET);
  await expect(editor.canvasItems(BUTTON_COMP_TYPE)).toHaveCount(TWO_BUTTONS);
  await expect
    .poll(async () => buttonsIn((await getAppDsl(page.request, appId)).applicationDSL), {
      timeout: SAVE_POLL_TIMEOUT_MS,
      message: "the newer save, with both buttons, is stored",
    })
    .toBe(TWO_BUTTONS);
  const olderRequest = held as Request;
  expect(olderRequest.url(), "control: the held save carries its number in the query").toContain(`${EDITING_DSL_SEQUENCE_PARAM}=`);

  const lateAnswer = await page.request.fetch(olderRequest);

  const answer = await lateAnswer.json();
  expect(lateAnswer.status(), "the older save is refused").toBe(EDITING_DSL_OUTDATED_STATUS);
  expect(answer.code, "with the code of an outdated save").toBe(EDITING_DSL_OUTDATED_CODE);
  expect(
    buttonsIn((await getAppDsl(page.request, appId)).applicationDSL),
    "the stored app still has both buttons",
  ).toBe(TWO_BUTTONS);
});
