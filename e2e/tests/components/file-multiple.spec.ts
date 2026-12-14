import type { Page } from "@playwright/test";
import { appDsl, component, stackItems, text } from "../../src/dsl/builders";
import { expect, test } from "../../src/fixtures";
import { openSeededApp } from "../../src/simple-components/seed";

/**
 * Issue #2220: with "Upload Type" set to "Multiple" the file component kept only one of the files selected together.
 * Every file of the batch must reach `file1.files` and `file1.value`, in the button mode and in the drag area mode
 * (`client/packages/lowcoder/src/comps/comps/fileComp/fileComp.tsx` and `draggerUpload.tsx`: both commit a batch once,
 * when its last file is done, and must keep the files done earlier in the controlled list until then).
 */
const COMPONENT_ID = "e2e-component";
const STATE_TEXT_ID = "e2e-state";
const BATCH = [
  { name: "a.txt", mimeType: "text/plain", buffer: Buffer.from("first") },
  { name: "b.txt", mimeType: "text/plain", buffer: Buffer.from("second") },
  { name: "c.txt", mimeType: "text/plain", buffer: Buffer.from("third") },
] as const;
const BATCH_NAMES = BATCH.map((file) => file.name).join(",");
const BATCH_STATE = `files=${BATCH.length}:${BATCH_NAMES}:values=${BATCH.length}`;
const EMPTY_STATE = "files=0::values=0";
/** `uploadMode` values of the file component (`UploadModeOptions` in fileComp.tsx). */
const UPLOAD_MODES = ["button", "dragArea"] as const;
/** One text showing the count and the names of the committed files and the number of their encoded values. */
const STATE_EXPRESSION = "files={{file1.files.length}}:{{file1.files.map((f) => f.name).join(',')}}:values={{file1.value.length}}";

function appOf(comp: Record<string, unknown>): object {
  return appDsl(
    stackItems([
      component("file", { id: "c1", testId: COMPONENT_ID, comp }),
      text({ id: "t1", name: "tState", testId: STATE_TEXT_ID, text: STATE_EXPRESSION }),
    ]),
  );
}

for (const uploadMode of UPLOAD_MODES) {
  test.describe(`file component, upload mode ${uploadMode}`, () => {
    test("Multiple keeps every file selected together (#2220)", async ({ page, apiUser }) => {
      const { view } = await openSeededApp(page, page.request, {
        orgId: apiUser.orgId,
        name: `e2e-file-multiple-${uploadMode}`,
        dsl: appOf({ uploadType: "multiple", uploadMode }),
      });
      await expect(view.byTestId(STATE_TEXT_ID), "no file before the upload").toHaveText(EMPTY_STATE);

      await view.byTestId(COMPONENT_ID).locator('input[type="file"]').setInputFiles([...BATCH]);

      await expect(view.byTestId(STATE_TEXT_ID), "all the files of the batch, with their values").toHaveText(BATCH_STATE);
    });

    test("Single still keeps one file (control)", async ({ page, apiUser }) => {
      const { view } = await openSeededApp(page, page.request, {
        orgId: apiUser.orgId,
        name: `e2e-file-single-${uploadMode}`,
        dsl: appOf({ uploadType: "single", uploadMode }),
      });
      await expect(view.byTestId(STATE_TEXT_ID), "no file before the upload").toHaveText(EMPTY_STATE);

      await view.byTestId(COMPONENT_ID).locator('input[type="file"]').setInputFiles(BATCH[0]);

      await expect(view.byTestId(STATE_TEXT_ID), "the one file").toHaveText(`files=1:${BATCH[0].name}:values=1`);
    });
  });
}

/**
 * Issue #2220, the part of it that is about timing: a batch is committed when its files are encoded (`File.arrayBuffer`). A
 * selection made meanwhile must not replace the batch that is being encoded, and a file removed meanwhile must not come back
 * with it (`useUploadFiles` in client/packages/lowcoder/src/comps/comps/fileComp/fileComp.tsx). Encoding a small file takes a
 * few milliseconds, too short to select again in, so the files named `slow-*` are read slowly: the page's `arrayBuffer` waits
 * `SLOW_ENCODING_MS` for them. The next selection is made `UPLOAD_DONE_SETTLE_MS` after the first: measured on the e2e image
 * (a 150k-row CSV, 3 MB), the upload list shows a selected file after at most 1.5 s and a small file's after well under a
 * second, so the batch is uploaded and is being encoded then.
 */
const SLOW_FILE_PREFIX = "slow-";
const SLOW_ENCODING_MS = 4_000;
const UPLOAD_DONE_SETTLE_MS = 800;
const REMOVE_BUTTON_TITLE = "Remove file";
const slowFile = (name: string) => ({ name: `${SLOW_FILE_PREFIX}${name}`, mimeType: "text/plain", buffer: Buffer.from(name) });

/** Makes the page read a file whose name starts with `prefix` slowly; installed before the page loads. */
async function delayEncodingOfSlowFiles(page: Page): Promise<void> {
  await page.addInitScript(
    ({ prefix, delayMs }) => {
      const original = Blob.prototype.arrayBuffer;
      Blob.prototype.arrayBuffer = function (this: Blob) {
        const read = original.call(this);
        const name = (this as File).name;
        return name?.startsWith(prefix) ? read.then((buffer) => new Promise<ArrayBuffer>((resolve) => setTimeout(() => resolve(buffer), delayMs))) : read;
      };
    },
    { prefix: SLOW_FILE_PREFIX, delayMs: SLOW_ENCODING_MS },
  );
}

for (const uploadMode of UPLOAD_MODES) {
  test.describe(`file component, upload mode ${uploadMode}, a batch that is still being encoded`, () => {
    test("a second selection does not replace it (#2220)", async ({ page, apiUser }) => {
      await delayEncodingOfSlowFiles(page);
      const { view } = await openSeededApp(page, page.request, {
        orgId: apiUser.orgId,
        name: `e2e-file-race-${uploadMode}`,
        dsl: appOf({ uploadType: "multiple", uploadMode }),
      });
      await expect(view.byTestId(STATE_TEXT_ID), "no file before the upload").toHaveText(EMPTY_STATE);
      const input = view.byTestId(COMPONENT_ID).locator('input[type="file"]');

      await input.setInputFiles([slowFile("a.txt"), BATCH[1]]);
      await page.waitForTimeout(UPLOAD_DONE_SETTLE_MS);
      await expect(view.byTestId(STATE_TEXT_ID), "control: the first batch is still being encoded").toHaveText(EMPTY_STATE);
      await input.setInputFiles(BATCH[2]);

      await expect(view.byTestId(STATE_TEXT_ID), "the files of both selections").toHaveText(
        `files=3:${SLOW_FILE_PREFIX}a.txt,${BATCH[1].name},${BATCH[2].name}:values=3`,
        { timeout: SLOW_ENCODING_MS * 3 },
      );
    });

    test("a file removed meanwhile does not come back (#2220)", async ({ page, apiUser }) => {
      await delayEncodingOfSlowFiles(page);
      const { view } = await openSeededApp(page, page.request, {
        orgId: apiUser.orgId,
        name: `e2e-file-race-remove-${uploadMode}`,
        dsl: appOf({ uploadType: "multiple", uploadMode }),
      });
      const input = view.byTestId(COMPONENT_ID).locator('input[type="file"]');
      await input.setInputFiles(BATCH[0]);
      await expect(view.byTestId(STATE_TEXT_ID), "control: the first file is in").toHaveText(`files=1:${BATCH[0].name}:values=1`);

      await input.setInputFiles(slowFile("second.txt"));
      await page.waitForTimeout(UPLOAD_DONE_SETTLE_MS);
      await view.byTestId(COMPONENT_ID).getByTitle(REMOVE_BUTTON_TITLE).first().click();

      await expect(view.byTestId(STATE_TEXT_ID), "only the file that was not removed").toHaveText(
        `files=1:${SLOW_FILE_PREFIX}second.txt:values=1`,
        { timeout: SLOW_ENCODING_MS * 3 },
      );
    });
  });
}
