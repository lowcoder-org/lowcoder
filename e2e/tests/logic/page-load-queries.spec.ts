import type { APIRequestContext } from "@playwright/test";
import { createApp, publishApp } from "../../src/api/client";
import { appDsl, button, jsQuery, stackItems, text } from "../../src/dsl/builders";
import { expect, test } from "../../src/fixtures";
import { AppViewPage } from "../../src/pages/AppViewPage";

/**
 * A page-load JavaScript query that reads the data of another page-load query. The reading query is not ready when its view
 * mounts (the other query has not answered), and a JavaScript query is run on page load only from that mount
 * (`comps/queries/queryComp.tsx`), so it is never run.
 */

const DEPENDENCY_VALUE = 5;
const QUIET = { showSuccess: false } as const;
const DEPENDENCY_ID = "t-dep";
const READS_ID = "t-reads";
const MANUAL_ID = "t-manual";
const MANUAL_BUTTON_ID = "b-manual";
const READ_SCRIPT = `return jsDep.data;`;

async function seedApp(request: APIRequestContext, orgId: string): Promise<string> {
  const dsl = appDsl(
    stackItems([
      text({ id: "x1", name: "tDep", testId: DEPENDENCY_ID, text: "dep={{jsDep.data}}" }),
      text({ id: "x2", name: "tReads", testId: READS_ID, text: "reads={{jsReads.data}} msg={{jsReads.message}}" }),
      text({ id: "x3", name: "tManual", testId: MANUAL_ID, text: "manual={{jsManual.data}}" }),
      button({ id: "b1", name: "bManual", text: "RunManual", testId: MANUAL_BUTTON_ID, onClickQuery: "jsManual" }),
    ]),
    {
      queries: [
        jsQuery({ id: "q1", name: "jsDep", script: `return ${DEPENDENCY_VALUE};`, trigger: "automatic", notification: QUIET }),
        jsQuery({ id: "q2", name: "jsReads", script: READ_SCRIPT, trigger: "automatic", notification: QUIET }),
        jsQuery({ id: "q3", name: "jsManual", script: READ_SCRIPT, trigger: "manual", notification: QUIET }),
      ],
    },
  );
  const { appId } = await createApp(request, { orgId, name: "e2e-page-load-queries", dsl });
  await publishApp(request, appId);
  return appId;
}

test.describe("page-load queries that read other queries", () => {
  test(
    "a page-load JavaScript query that reads another page-load query runs once that query has answered",
    async ({ page, apiUser }) => {
      const appId = await seedApp(page.request, apiUser.orgId);
      const view = new AppViewPage(page);

      await view.open(appId);

      await expect(view.byTestId(DEPENDENCY_ID), "control: the query that is read ran on page load").toHaveText(`dep=${DEPENDENCY_VALUE}`);
      await expect(view.byTestId(READS_ID), "the query that reads it ran too").toHaveText(`reads=${DEPENDENCY_VALUE} msg=`);
    },
  );

  test("the same script run from a button after the other query has answered returns its data (control)", async ({ page, apiUser }) => {
    const appId = await seedApp(page.request, apiUser.orgId);
    const view = new AppViewPage(page);
    await view.open(appId);
    await expect(view.byTestId(DEPENDENCY_ID), "the query that is read ran on page load").toHaveText(`dep=${DEPENDENCY_VALUE}`);
    await expect(view.byTestId(MANUAL_ID), "before: the manual query has not run").toHaveText("manual=");

    await view.buttonByTestId(MANUAL_BUTTON_ID).click();

    await expect(view.byTestId(MANUAL_ID), "the manual query read the data").toHaveText(`manual=${DEPENDENCY_VALUE}`);
  });
});
