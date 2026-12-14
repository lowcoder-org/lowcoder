import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test as base, type APIRequestContext } from "@playwright/test";
import { setOrgCommonSetting } from "../../src/api/client";
import { DEFAULT_HOME_PAGE_SETTING_KEY, orgCommonSettingsPath, RESTRICT_TO_HOME_PAGE_SETTING_KEY } from "../../src/constants";

/** Unit tests of `setOrgCommonSetting` against a local server that stands in for the app: no stack is needed. */
const SERVER_HOST = "127.0.0.1";
const ORG_ID = "org1";
/** An organisation the local server refuses, as the app refuses a caller who is no admin of it. */
const FORBIDDEN_ORG_ID = "org2";
const FORBIDDEN_STATUS = 403;
const FORBIDDEN_CODE = 5000;

interface Received {
  method: string;
  url: string;
  body: unknown;
}

const test = base.extend<{ received: Received[]; api: APIRequestContext }>({
  received: async ({}, use) => {
    await use([]);
  },
  api: async ({ received, playwright }, use) => {
    const server: Server = createServer(async (request, response) => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) {
        chunks.push(chunk as Buffer);
      }
      received.push({ method: request.method ?? "", url: request.url ?? "", body: JSON.parse(Buffer.concat(chunks).toString("utf8")) });
      const refused = request.url === orgCommonSettingsPath(FORBIDDEN_ORG_ID);
      response
        .writeHead(refused ? FORBIDDEN_STATUS : 200, { "content-type": "application/json" })
        .end(JSON.stringify(refused ? { code: FORBIDDEN_CODE, success: false, message: "no" } : { code: 1, success: true, data: true }));
    });
    await new Promise<void>((resolve) => server.listen(0, SERVER_HOST, resolve));
    const context = await playwright.request.newContext({ baseURL: `http://${SERVER_HOST}:${(server.address() as AddressInfo).port}` });
    await use(context);
    await context.dispose();
    await new Promise((resolve) => server.close(resolve));
  },
});

for (const [key, value] of [
  [DEFAULT_HOME_PAGE_SETTING_KEY, "app1"],
  [RESTRICT_TO_HOME_PAGE_SETTING_KEY, true],
] as const) {
  test(`setOrgCommonSetting puts the key ${key} and its value on the workspace's common settings`, async ({ api, received }) => {
    await setOrgCommonSetting(api, ORG_ID, key, value);
    console.log("[setOrgCommonSetting] input", { orgId: ORG_ID, key, value }, "result", received);

    expect(received).toEqual([{ method: "PUT", url: orgCommonSettingsPath(ORG_ID), body: { key, value } }]);
  });
}

test("setOrgCommonSetting fails with the action and the answer when the server refuses", async ({ api }) => {
  const outcome = await setOrgCommonSetting(api, FORBIDDEN_ORG_ID, RESTRICT_TO_HOME_PAGE_SETTING_KEY, true).then(
    () => "stored",
    (error: Error) => error.message,
  );
  console.log("[setOrgCommonSetting] input", { orgId: FORBIDDEN_ORG_ID }, "result", outcome);

  expect(outcome).toContain(`set the common setting ${RESTRICT_TO_HOME_PAGE_SETTING_KEY} of ${FORBIDDEN_ORG_ID}`);
  expect(outcome).toContain(String(FORBIDDEN_STATUS));
});
