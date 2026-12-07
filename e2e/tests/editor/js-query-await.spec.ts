import { createApp, getAppDsl } from "../../src/api/client";
import { SAVE_POLL_TIMEOUT_MS } from "../../src/constants";
import { expect, test } from "../../src/fixtures";
import { EditorPage } from "../../src/pages/EditorPage";
import { QueryPanel } from "../../src/pages/QueryPanel";

/** The editor of a JavaScript query accepts a top-level `await` and the query runs (#1504). */

const DEFECT = { type: "defect", description: "D-128" };
const QUERY_NAME = "query1";
/** A name the script never uses: the linter underlines it, which shows that it read past the `await`. */
const UNUSED_NAME = "unusedMarker";
/** One line, so neither the editor's auto-indent nor its completion takes part. */
const SCRIPT = `const ${UNUSED_NAME} = 1; const v = await Promise.resolve(21); return v * 2`;
const RESULT = "42";

test(
  "the JavaScript query editor accepts a top-level await and the query runs",
  { annotation: DEFECT },
  async ({ page, apiUser }) => {
    const { appId } = await createApp(page.request, { orgId: apiUser.orgId, name: "e2e-js-query-await" });
    const editor = new EditorPage(page);
    const queries = new QueryPanel(page);

    await editor.open(appId);
    await queries.createJavaScript();
    await queries.setCode(SCRIPT);
    // as in js-query.spec.ts: the saved app holding the script shows that the query has it
    await expect
      .poll(async () => JSON.stringify((await getAppDsl(page.request, appId)).applicationDSL), {
        timeout: SAVE_POLL_TIMEOUT_MS,
        message: "the saved app holds the script",
      })
      .toContain(SCRIPT);

    await expect(queries.lintErrorRanges(), "the only lint error is the unused name").toHaveText([UNUSED_NAME]);

    await queries.run();

    await expect(queries.runSuccessful(QUERY_NAME), "the query ran").toBeVisible();
    await expect(page.getByText(RESULT, { exact: true }), "the result is shown").toBeVisible();
  },
);
