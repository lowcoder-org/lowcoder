import type { Page, WebSocketRoute } from "@playwright/test";
import type { RegisteredUser } from "../../src/api/client";
import { NEGATIVE_EVENT_WINDOW_MS } from "../../src/constants";
import { button, jsQuery, stackItems, text } from "../../src/dsl/builders";
import { openSeededView } from "../../src/components/scenario";
import { expect, test } from "../../src/fixtures";
import { expectTextStays } from "../../src/logic/helpers";

/**
 * What the stream query does with the frames it receives. The socket is answered by the test (`routeWebSocket`) and
 * never reaches a server; its address is on the app's own host.
 */
const STREAM_PATH = "/e2e-stream";
/** The data of a stream query right after the connection (the product's spelling). */
const CONNECTED_TEXT = "Socket connection successfull";
const INVALID_MESSAGE = "The stream message is not valid JSON";

async function openStream(page: Page, apiUser: RegisteredUser, baseURL: string) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  let socket: WebSocketRoute | undefined;
  await page.routeWebSocket(`**${STREAM_PATH}`, (route) => {
    socket = route;
  });
  const query = {
    ...(jsQuery({ id: "q", name: "streamq", script: "", notification: { showSuccess: false, showFail: false } }) as Record<string, unknown>),
    compType: "streamApi",
    datasourceId: "",
    comp: { path: `${baseURL.replace(/^http/, "ws")}${STREAM_PATH}` },
  };
  const bound = (testId: string, expression: string) => text({ id: testId, name: testId, testId, text: expression });
  await openSeededView(
    page,
    apiUser.orgId,
    "e2e-stream",
    stackItems([
      button({ id: "run", name: "run", text: "Connect", testId: "run", onClickQuery: "streamq" }),
      bound("data", "{{JSON.stringify(streamq.data)}}"),
      bound("success", "{{String(streamq.success)}}"),
      bound("message", "{{streamq.message}}"),
    ]),
    { queries: [query] },
  );
  await page.getByTestId("run").getByRole("button").click();
  await expect.poll(() => socket !== undefined, { message: "control: the query opened the socket" }).toBe(true);
  const data = page.getByTestId("data");
  await expect(data, "control: connected").toContainText(CONNECTED_TEXT);
  return { send: (frame: string | Buffer) => socket!.send(frame), data, success: page.getByTestId("success"), message: page.getByTestId("message"), errors };
}

/** Sends a text frame and waits for it, as the control that frames arrive. */
async function sendControl(stream: Awaited<ReturnType<typeof openStream>>): Promise<void> {
  stream.send(JSON.stringify({ marker: "text-control" }));
  await expect(stream.data, "control: a text frame reaches the data").toContainText("text-control");
}

test("a binary JSON frame updates the stream query's data like a text frame", async ({ page, apiUser, baseURL }) => {
  const stream = await openStream(page, apiUser, baseURL!);
  await sendControl(stream);

  stream.send(Buffer.from(JSON.stringify({ marker: "binary-probe" })));

  await expect(stream.data, "the binary frame's data").toContainText("binary-probe");
  expect(stream.errors, "no page error").toEqual([]);
});

test("a frame that is not JSON fails the stream query with a message", async ({ page, apiUser, baseURL }) => {
  const stream = await openStream(page, apiUser, baseURL!);
  await sendControl(stream);

  stream.send("not json");

  await expect(stream.success, "the query is failed").toHaveText("false");
  await expect(stream.message, "and says why").toContainText(INVALID_MESSAGE);
  expect(stream.errors, "no page error").toEqual([]);
});

test("consecutive text frames reach the data in order", async ({ page, apiUser, baseURL }) => {
  const stream = await openStream(page, apiUser, baseURL!);

  stream.send(JSON.stringify({ n: 1 }));
  await expect(stream.data, "the first frame").toHaveText('{"n":1}');
  stream.send(JSON.stringify({ n: 2 }));

  await expect(stream.data, "the second frame").toHaveText('{"n":2}');
});

test("a binary frame followed at once by a text frame ends with the text frame's data", async ({ page, apiUser, baseURL }) => {
  const stream = await openStream(page, apiUser, baseURL!);

  stream.send(Buffer.from(JSON.stringify({ n: 1 })));
  stream.send(JSON.stringify({ n: 2 }));

  await expect(stream.data, "the later frame").toHaveText('{"n":2}');
  await expectTextStays(page, stream.data, '{"n":2}', "the earlier binary frame does not overtake it", { windowMs: NEGATIVE_EVENT_WINDOW_MS });
});

test("a null frame sets the data to null, as today", async ({ page, apiUser, baseURL }) => {
  const stream = await openStream(page, apiUser, baseURL!);
  stream.send(JSON.stringify({ marker: "x" }));
  await expect(stream.data, "control").toContainText("marker");

  stream.send("null");

  await expect(stream.data, "the data is null").toHaveText("null");
});
