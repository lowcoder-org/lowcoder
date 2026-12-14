import type { Page, Response } from "@playwright/test";
import type { RegisteredUser } from "../../src/api/client";
import { API_PATHS, TEST_PASSWORD } from "../../src/constants";
import { button, jsQuery, stackItems, text } from "../../src/dsl/builders";
import { openSeededView } from "../../src/components/scenario";
import { expect, test } from "../../src/fixtures";

/** `utils.resetPassword` as a script sees it: what the awaited call gives on success and on failure. */
/** A throw-away password the signed-in test user changes to; it meets the password rules. */
const NEW_PASSWORD = "throwaway-new-password-928!";
/** An old password that is not the user's. */
const WRONG_PASSWORD = "not-the-password-731!";
/** The text of the HTTP client (axios) for a request that got no answer. */
const NO_ANSWER_MESSAGE = "Network Error";

/** The script's body: the call's result, or the message it was rejected with. */
function resetScript(oldPassword: string): string {
  return `return (async () => { try { return String(await utils.resetPassword(${JSON.stringify(oldPassword)}, ${JSON.stringify(NEW_PASSWORD)})); } catch (e) { return "rejected: " + e.message; } })();`;
}

async function openResetApp(page: Page, apiUser: RegisteredUser, oldPassword: string) {
  const query = jsQuery({ id: "q", name: "resetq", script: resetScript(oldPassword), notification: { showSuccess: false, showFail: false } });
  await openSeededView(
    page,
    apiUser.orgId,
    "e2e-reset-password",
    stackItems([button({ id: "run", name: "run", text: "Reset", testId: "run", onClickQuery: "resetq" }), text({ id: "result", name: "result", testId: "result", text: "{{resetq.data}}" })]),
    { queries: [query] },
  );
  return {
    run: () => page.getByTestId("run").getByRole("button").click(),
    result: page.getByTestId("result"),
    // the message popup has no role or test id: its antd class is the only handle (`messageInstance`, hooks/utilsComp.ts)
    popup: (message: string) => page.locator(".ant-message-notice").filter({ hasText: message }),
  };
}

async function answerOf(response: Promise<Response>): Promise<{ status: number; success: boolean; message: string }> {
  const answer = await response;
  const body = (await answer.json()) as { success: boolean; message: string };
  return { status: answer.status(), success: body.success, message: body.message };
}

const passwordAnswer = (page: Page): Promise<Response> => page.waitForResponse((response) => new URL(response.url()).pathname === API_PATHS.USER_PASSWORD);

test("utils.resetPassword resolves true when the password is changed", async ({ page, apiUser }) => {
  const app = await openResetApp(page, apiUser, TEST_PASSWORD);
  const response = passwordAnswer(page);

  await app.run();

  expect(await answerOf(response), "control: the password is changed").toMatchObject({ status: 200, success: true });
  await expect(app.result, "the awaited result").toHaveText("true");
});

test("utils.resetPassword rejects with the server's message when the old password is wrong", async ({ page, apiUser }) => {
  const app = await openResetApp(page, apiUser, WRONG_PASSWORD);
  const response = passwordAnswer(page);

  await app.run();

  const answer = await answerOf(response);
  expect(answer.success, "control: the server refuses").toBe(false);
  expect(answer.message, "control: and says why").not.toBe("");
  await expect(app.popup(answer.message), "control: the popup shows the server's message").toBeVisible();
  await expect(app.result, "the call is rejected with that message").toHaveText(`rejected: ${answer.message}`);
});

test("utils.resetPassword rejects with the request's message when the request gets no answer", async ({ page, apiUser }) => {
  const app = await openResetApp(page, apiUser, TEST_PASSWORD);
  let requests = 0;
  await page.route(`**${API_PATHS.USER_PASSWORD}`, (route) => {
    requests += 1;
    return route.abort("failed");
  });

  await app.run();

  await expect.poll(() => requests, { message: "control: the request was made and aborted" }).toBe(1);
  await expect(app.result, "the call is rejected with the request's message").toHaveText(`rejected: ${NO_ANSWER_MESSAGE}`);
  await expect(app.popup(NO_ANSWER_MESSAGE), "and the popup shows it").toBeVisible();
});
