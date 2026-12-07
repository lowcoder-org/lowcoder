import type { Page, WebSocketRoute } from "@playwright/test";
import type { RegisteredUser } from "../../src/api/client";
import { NEGATIVE_EVENT_WINDOW_MS } from "../../src/constants";
import { button, eventHandler, jsQuery, setTempState, stackItems, tempState, text } from "../../src/dsl/builders";
import { openSeededView } from "../../src/components/scenario";
import { expect, test } from "../../src/fixtures";
import { expectTextStays } from "../../src/logic/helpers";
import { PNG_RED } from "../../src/media";

/**
 * What the stream query does with the frames it receives. The socket is answered by the test (`routeWebSocket`) and
 * never reaches a server; its address is on the app's own host.
 */
const STREAM_PATH = "/e2e-stream";
/** The data of a stream query right after the connection (the product's spelling). */
const CONNECTED_TEXT = "Socket connection successfull";
const INVALID_MESSAGE = "The stream message is not valid JSON";
const TOO_LARGE_MESSAGE = "more than the limit of";
/** One byte more than the product's `STREAM_BINARY_FRAME_MAX_BYTES` (`streamQueryMessage.ts`, 10 MiB). */
const OVER_LIMIT_BYTES = 10 * 1024 * 1024 + 1;
const PNG_RED_BASE64 = PNG_RED.slice(PNG_RED.indexOf(",") + 1);
/** The 8 bytes ComfyUI puts before an image: event type 1, image format 2 (PNG). */
const COMFY_HEADER = Buffer.from([0, 0, 0, 1, 0, 0, 0, 2]);
/** What the recipe texts show while the data is not a binary frame. */
const NO_BINARY = "no-binary";
const BINARY_DEFECT = { annotation: { type: "defect", description: "D-99" } };

async function openStream(page: Page, apiUser: RegisteredUser, baseURL: string) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  let socket: WebSocketRoute | undefined;
  await page.routeWebSocket(`**${STREAM_PATH}`, (route) => {
    socket = route;
  });
  const query = {
    ...(jsQuery({
      id: "q",
      name: "streamq",
      script: "",
      notification: { showSuccess: false, showFail: false },
      onEvent: [eventHandler("fail", setTempState("failState", "fired"))],
    }) as Record<string, unknown>),
    compType: "streamApi",
    datasourceId: "",
    comp: { path: `${baseURL.replace(/^http/, "ws")}${STREAM_PATH}` },
  };
  const bound = (testId: string, expression: string) => text({ id: testId, name: testId, testId, text: expression });
  /** A recipe of the websocket data source page, run only on a binary frame's data. */
  const onBinary = (recipe: string) => `{{streamq.data?.binary ? ${recipe} : "${NO_BINARY}"}}`;
  await openSeededView(
    page,
    apiUser.orgId,
    "e2e-stream",
    stackItems([
      button({ id: "run", name: "run", text: "Connect", testId: "run", onClickQuery: "streamq" }),
      bound("data", "{{JSON.stringify(streamq.data)}}"),
      bound("success", "{{String(streamq.success)}}"),
      bound("message", "{{streamq.message}}"),
      bound("imageUrl", onBinary(`"data:" + streamq.data.type + ";base64," + streamq.data.base64`)),
      bound("comfyUrl", onBinary(`"data:image/png;base64," + btoa(atob(streamq.data.base64).slice(8))`)),
      bound("failEvent", "{{String(failState.value)}}"),
    ]),
    { queries: [query], tempStates: [tempState({ id: "f", name: "failState", value: "null" })] },
  );
  await page.getByTestId("run").getByRole("button").click();
  await expect.poll(() => socket !== undefined, { message: "control: the query opened the socket" }).toBe(true);
  const data = page.getByTestId("data");
  await expect(data, "control: connected").toContainText(CONNECTED_TEXT);
  return {
    send: (frame: string | Buffer) => socket!.send(frame),
    data,
    success: page.getByTestId("success"),
    message: page.getByTestId("message"),
    imageUrl: page.getByTestId("imageUrl"),
    comfyUrl: page.getByTestId("comfyUrl"),
    failEvent: page.getByTestId("failEvent"),
    errors,
  };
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

test("a text frame that is not JSON fails the stream query with a message", async ({ page, apiUser, baseURL }) => {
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

test("a binary frame that is not JSON becomes the stream query's data with its bytes", BINARY_DEFECT, async ({ page, apiUser, baseURL }) => {
  const stream = await openStream(page, apiUser, baseURL!);
  await sendControl(stream);
  await expect(stream.imageUrl, "before: no binary frame yet").toHaveText(NO_BINARY);

  stream.send(Buffer.from(PNG_RED_BASE64, "base64"));

  await expect(stream.data, "a binary value").toContainText('"binary":true');
  await expect(stream.data, "its sniffed type").toContainText('"type":"image/png"');
  await expect(stream.data, "its bytes").toContainText(PNG_RED_BASE64);
  await expect(stream.success, "the query succeeded").toHaveText("true");
  await expect(stream.imageUrl, "the documented image expression").toHaveText(PNG_RED);
  expect(stream.errors, "no page error").toEqual([]);
});

test("the documented recipe recovers an image sent after an 8-byte header", BINARY_DEFECT, async ({ page, apiUser, baseURL }) => {
  const stream = await openStream(page, apiUser, baseURL!);
  await sendControl(stream);
  await expect(stream.comfyUrl, "before: no binary frame yet").toHaveText(NO_BINARY);

  stream.send(Buffer.concat([COMFY_HEADER, Buffer.from(PNG_RED_BASE64, "base64")]));

  await expect(stream.comfyUrl, "the image without the header").toHaveText(PNG_RED);
  await expect(stream.data, "the header makes the type unknown").toContainText('"type":"application/octet-stream"');
  expect(stream.errors, "no page error").toEqual([]);
});

test("a binary frame above the limit fails the stream query", BINARY_DEFECT, async ({ page, apiUser, baseURL }) => {
  const stream = await openStream(page, apiUser, baseURL!);
  await sendControl(stream);
  await expect(stream.failEvent, "before: no failure").toHaveText("null");

  stream.send(Buffer.alloc(OVER_LIMIT_BYTES, 0xff));

  await expect(stream.success, "the query is failed").toHaveText("false");
  await expect(stream.message, "and says why").toContainText(TOO_LARGE_MESSAGE);
  await expect(stream.failEvent, "the query's fail handler ran").toHaveText("fired");
  expect(stream.errors, "no page error").toEqual([]);
});
