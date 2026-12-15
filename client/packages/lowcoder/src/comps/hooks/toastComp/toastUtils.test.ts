import { render } from "@testing-library/react";
import { notificationInstance, TacoMarkDown } from "lowcoder-design";
import type { ReactElement } from "react";
import { TOAST_ID_PREFIX, TOAST_TEXT_FORMATS } from "./toastConstants";
import {
  closeTarget,
  InvalidToastIdError,
  InvalidToastTextFormatError,
  newNotificationId,
  resolveNotificationId,
  resolveTextFormat,
  showNotificationProgrammatic,
  showNotificationWithEvents,
  ToastConfig,
  toastContent,
  ToastStateHandlers,
  toastStateHandlers,
} from "./toastUtils";

// The sanitisation tests need the real renderer: the shared jest config maps `react-markdown` to a pass-through mock.
// A relative file path is not matched by its anchored `^react-markdown$`, and the subpath `react-markdown/index.js` is
// refused by the package's `exports`.
jest.mock("react-markdown", () => jest.requireActual("../../../../../../node_modules/react-markdown/index.js"));

jest.mock("lowcoder-design", () => ({
  ...jest.requireActual("lowcoder-design"),
  notificationInstance: {
    info: jest.fn(),
    success: jest.fn(),
    warning: jest.fn(),
    error: jest.fn(),
    destroy: jest.fn(),
  },
}));

const antd = notificationInstance as unknown as Record<string, jest.Mock>;
const KEY = "order-42";

/**
 * What loading `react-markdown` may take. `TacoMarkDown` imports it lazily (lowcoder-design `markdown.tsx:10`), so the
 * first test that renders markdown would otherwise pay for transforming and evaluating it inside its own 1000 ms
 * `findByText` limit, which a cold cache on a busy machine exceeds.
 */
const LAZY_MODULE_LOAD_TIMEOUT_MS = 60_000;

/** What `fn` throws, or `undefined` when it returns. */
function thrownBy(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  return undefined;
}

const config = (over: Partial<ToastConfig> = {}): ToastConfig => ({
  title: "Title",
  description: "Description",
  type: "info",
  duration: 0,
  placement: "top",
  dismissible: true,
  showProgress: false,
  pauseOnHover: true,
  key: KEY,
  instanceId: "i1",
  textFormat: "text",
  ...over,
});

const handlerMocks = () => ({
  onEvent: jest.fn(),
  setVisible: jest.fn(),
  setLastNotificationId: jest.fn(),
  setEventNotificationId: jest.fn(),
});

/** A stand-in for the toast comp: each child gives its default and records what is dispatched to it. */
function standInComp(over: Record<string, unknown> = {}) {
  const onEvent = jest.fn();
  const defaults: Record<string, unknown> = {
    title: "",
    description: "",
    type: "info",
    duration: 4.5,
    placement: "bottomRight",
    dismissible: true,
    showProgress: false,
    pauseOnHover: true,
    instanceId: "i1",
    notificationId: "",
    lastNotificationId: "",
    eventNotificationId: "",
    textFormat: "text",
    visible: false,
    onEvent,
    ...over,
  };
  const children = Object.fromEntries(
    Object.entries(defaults).map(([name, value]) => [
      name,
      { getView: () => value, dispatchChangeValueAction: jest.fn() },
    ])
  );
  return { comp: { children }, children, onEvent };
}

describe("resolveNotificationId", () => {
  test.each([
    ["the option id beats key and component id", { id: "a", key: "b" }, "c", "a"],
    ["the legacy option key beats the component id", { key: "b" }, "c", "b"],
    ["the component id is used without options", {}, "c", "c"],
    ["a blank id falls through to the key", { id: " ", key: "b" }, "c", "b"],
    ["null and an empty string fall through", { id: null, key: "" }, "c", "c"],
    ["a number becomes text", { id: 7 }, "c", "7"],
  ])("%s", (_title, options, componentId, expected) => {
    const result = resolveNotificationId(options, componentId);
    console.log("input", { options, componentId }, "result", result);
    expect(result).toBe(expected);
  });

  test("generates an id when neither options nor component give one", () => {
    const result = resolveNotificationId({}, "");
    console.log("input", { options: {}, componentId: "" }, "result", result);
    expect(result.startsWith(TOAST_ID_PREFIX)).toBe(true);
  });

  test.each([[{}], [[]], [true], [NaN]])("refuses the id %p", (id) => {
    const error = thrownBy(() => resolveNotificationId({ id } as any, "c"));
    console.log("input", { id }, "result", String(error));
    expect(error).toBeInstanceOf(InvalidToastIdError);
    expect((error as Error).name).toBe("InvalidToastIdError");
  });
});

describe("newNotificationId", () => {
  test("two ids of the same millisecond differ", () => {
    const now = () => 1000;
    const result = [newNotificationId(now), newNotificationId(now)];
    console.log("input", { now: now() }, "result", result);
    expect(result[0]).not.toBe(result[1]);
    expect(result.every((id) => id.startsWith(`${TOAST_ID_PREFIX}1000-`))).toBe(true);
  });
});

describe("closeTarget", () => {
  test.each([
    ["n1", "x", "n1"],
    [7, "x", "7"],
    [undefined, "x", "x"],
    [null, "x", "x"],
    ["", "x", "x"],
    ["", "", ""],
  ])("of %p with the last id %p is %p", (param, lastId, expected) => {
    const result = closeTarget(param, lastId);
    console.log("input", { param, lastId }, "result", result);
    expect(result).toBe(expected);
  });

  test.each([[{}], [false], [Infinity]])("refuses %p", (param) => {
    const error = thrownBy(() => closeTarget(param, "x"));
    console.log("input", { param }, "result", String(error));
    expect(error).toBeInstanceOf(InvalidToastIdError);
  });
});

describe("showNotificationWithEvents", () => {
  test("shows with key and placement, then records the id as the last one", () => {
    const handlers = handlerMocks();
    const result = showNotificationWithEvents(config(), handlers);
    const args = antd.info.mock.calls[0]?.[0];
    console.log("input", config(), "result", result, "antd", args, "last", handlers.setLastNotificationId.mock.calls);
    expect(result).toBe(KEY);
    expect(args).toMatchObject({ key: KEY, placement: "top", message: "Title", description: "Description" });
    expect(handlers.setLastNotificationId).toHaveBeenCalledWith(KEY);
    expect(antd.info.mock.invocationCallOrder[0]).toBeLessThan(
      handlers.setLastNotificationId.mock.invocationCallOrder[0]
    );
  });

  test.each(["close", "click"] as const)("%s dispatches the id before the event", (eventName) => {
    const handlers = handlerMocks();
    showNotificationWithEvents(config(), handlers);
    const args = antd.info.mock.calls[0][0];
    if (eventName === "close") {
      args.onClose();
    } else {
      args.onClick();
    }
    const order = {
      eventId: handlers.setEventNotificationId.mock.invocationCallOrder[0],
      event: handlers.onEvent.mock.invocationCallOrder[0],
    };
    console.log("input", eventName, "result", {
      ids: handlers.setEventNotificationId.mock.calls,
      events: handlers.onEvent.mock.calls,
      visible: handlers.setVisible.mock.calls,
      order,
    });
    expect(handlers.setEventNotificationId).toHaveBeenCalledWith(KEY);
    expect(handlers.onEvent.mock.calls).toEqual([[eventName]]);
    expect(order.eventId).toBeLessThan(order.event);
    expect(handlers.setVisible.mock.calls).toEqual(eventName === "close" ? [[true], [false]] : [[true]]);
  });

  test.each([
    ["text", false],
    ["markdown", true],
  ] as const)("in the %s format passes antd an element: %p", (textFormat, isElement) => {
    showNotificationWithEvents(config({ textFormat }), handlerMocks());
    const args = antd.info.mock.calls[0][0];
    const result = [args.message, args.description].map((content) =>
      typeof content === "string" ? content : { type: content.type.displayName, children: content.props.children }
    );
    console.log("input", { textFormat, title: "Title", description: "Description" }, "result", result);
    expect(args.message.type === TacoMarkDown).toBe(isElement);
    expect(args.description.type === TacoMarkDown).toBe(isElement);
  });

  test("passes no description to antd for an empty one in the markdown format", () => {
    const input = config({ textFormat: "markdown", description: "" });
    showNotificationWithEvents(input, handlerMocks());
    const result = antd.info.mock.calls[0][0].description;
    console.log("input", input, "result", result);
    expect(result).toBeUndefined();
  });

  test("shows nothing and calls no handler without title and description", () => {
    const handlers: Record<keyof ToastStateHandlers, jest.Mock> = handlerMocks();
    const input = config({ title: "", description: "" });
    const result = showNotificationWithEvents(input, handlers as unknown as ToastStateHandlers);
    const calls = Object.fromEntries(Object.entries(handlers).map(([name, mock]) => [name, mock.mock.calls.length]));
    console.log("input", input, "result", result, "antd calls", antd.info.mock.calls.length, "handler calls", calls);
    expect(antd.info).not.toHaveBeenCalled();
    Object.values(handlers).forEach((mock) => expect(mock).not.toHaveBeenCalled());
  });
});

describe("toastStateHandlers", () => {
  test("each handler writes to its own child of the comp", () => {
    const { comp, children, onEvent } = standInComp();
    const handlers = toastStateHandlers(comp);
    handlers.setVisible(true);
    handlers.setLastNotificationId("last");
    handlers.setEventNotificationId("event");
    const result = {
      visible: children.visible.dispatchChangeValueAction.mock.calls,
      last: children.lastNotificationId.dispatchChangeValueAction.mock.calls,
      event: children.eventNotificationId.dispatchChangeValueAction.mock.calls,
      onEventIsTheCompsOwn: handlers.onEvent === onEvent,
    };
    console.log("input", { visible: true, last: "last", event: "event" }, "result", result);
    expect(result).toEqual({ visible: [[true]], last: [["last"]], event: [["event"]], onEventIsTheCompsOwn: true });
  });
});

describe("showNotificationProgrammatic", () => {
  test.each([
    [{ id: "s-1" }, "s-1"],
    [{ key: "k-1" }, "k-1"],
  ])("with the options %p returns and shows that id", (options, id) => {
    const { comp, children, onEvent } = standInComp();
    const result = showNotificationProgrammatic(["hi", options], "info", comp);
    const args = antd.info.mock.calls[0]?.[0];
    args.onClose();
    const closed = {
      eventIds: children.eventNotificationId.dispatchChangeValueAction.mock.calls,
      events: onEvent.mock.calls,
    };
    console.log("input", { text: "hi", options }, "result", result, "antd", args, "after close", closed);
    expect(result).toBe(id);
    expect(args.key).toBe(id);
    expect(children.lastNotificationId.dispatchChangeValueAction).toHaveBeenCalledWith(id);
    expect(closed).toEqual({ eventIds: [[id]], events: [["close"]] });
    expect(children.eventNotificationId.dispatchChangeValueAction.mock.invocationCallOrder[0]).toBeLessThan(
      onEvent.mock.invocationCallOrder[0]
    );
  });

  test("without an id option uses the component's notification id", () => {
    const { comp } = standInComp({ notificationId: "n-42" });
    const result = showNotificationProgrammatic(["hi"], "success", comp);
    console.log("input", { notificationId: "n-42" }, "result", result, "antd", antd.success.mock.calls[0]?.[0]);
    expect(result).toBe("n-42");
    expect(antd.success.mock.calls[0][0].key).toBe("n-42");
  });

  test("an invalid id shows nothing and throws", () => {
    const { comp } = standInComp();
    const options = { id: { nested: 1 } };
    const error = thrownBy(() => showNotificationProgrammatic(["hi", options], "info", comp));
    console.log("input", options, "result", String(error), "antd calls", antd.info.mock.calls.length);
    expect(error).toBeInstanceOf(InvalidToastIdError);
    expect(antd.info).not.toHaveBeenCalled();
  });
});

describe("toastContent", () => {
  beforeAll(async () => {
    await import("react-markdown");
  }, LAZY_MODULE_LOAD_TIMEOUT_MS);

  test("is the string itself in the text format", () => {
    const result = toastContent("a", TOAST_TEXT_FORMATS.TEXT);
    console.log("input", { text: "a", format: "text" }, "result", result);
    expect(result).toBe("a");
  });

  test("is a TacoMarkDown of the string in the markdown format", () => {
    const result = toastContent("a", TOAST_TEXT_FORMATS.MARKDOWN) as ReactElement;
    console.log("input", { text: "a", format: "markdown" }, "result", result);
    expect(result.type).toBe(TacoMarkDown);
    expect(result.props.children).toBe("a");
  });

  test("leaves an empty text unchanged in the markdown format", () => {
    const result = toastContent("", TOAST_TEXT_FORMATS.MARKDOWN);
    console.log("input", { text: "", format: "markdown" }, "result", result);
    expect(result).toBe("");
  });

  // a script can pass a number as title or description, and the Markdown renderer throws for anything but a string
  test("renders a number a script passed as text in the markdown format", async () => {
    const input = 42 as unknown as string;
    const { findByText, container } = render(toastContent(input, TOAST_TEXT_FORMATS.MARKDOWN) as ReactElement);
    await findByText("42", { selector: "p" });
    console.log("input", input, "result", container.innerHTML);
    expect(container.textContent).toBe("42");
  });

  /**
   * The security property of the markdown format, with the real renderer and its sanitiser. What each assertion proves:
   * without `rehype-sanitize` only the `script` count changes, because React drops string event listeners and
   * react-markdown's URL transform empties a `javascript:` href on their own. (React never runs a `<script>` it renders,
   * so the element count is the assertion, not a `window` flag.)
   */
  test("renders markdown and inline HTML without scripts, event attributes or javascript links", async () => {
    const markdown =
      '**b** <img src=x onerror="window.__x=1"><script>window.__y=1</script> [x](javascript:alert(1)) ' +
      '<a href="javascript:alert(2)" onclick="window.__z=1">y</a> <b>bb</b><br>after';
    const { findByText, container } = render(toastContent(markdown, TOAST_TEXT_FORMATS.MARKDOWN) as ReactElement);
    await findByText("b", { selector: "strong" });
    const count = (selector: string) => container.querySelectorAll(selector).length;
    const result = {
      script: count("script"),
      imgOnError: count("img[onerror]"),
      onClick: count("[onclick]"),
      javascriptLink: count('a[href^="javascript:"]'),
      b: Array.from(container.querySelectorAll("b"), (element) => element.textContent),
      br: count("br"),
    };
    console.log("input", markdown, "result", result, "html", container.innerHTML);
    expect(result).toEqual({ script: 0, imgOnError: 0, onClick: 0, javascriptLink: 0, b: ["bb"], br: 1 });
  });
});

describe("resolveTextFormat", () => {
  test.each([
    [undefined, "markdown", "markdown"],
    [undefined, "text", "text"],
    ["text", "markdown", "text"],
    ["markdown", "text", "markdown"],
  ] as const)("of %p with the component format %p is %p", (value, componentFormat, expected) => {
    const result = resolveTextFormat(value, componentFormat);
    console.log("input", { value, componentFormat }, "result", result);
    expect(result).toBe(expected);
  });

  test.each([["html"], [""], [null], [1]])("refuses %p", (value) => {
    const error = thrownBy(() => resolveTextFormat(value, "text"));
    console.log("input", { value }, "result", String(error));
    expect(error).toBeInstanceOf(InvalidToastTextFormatError);
    expect((error as Error).name).toBe("InvalidToastTextFormatError");
  });
});

describe("showNotificationProgrammatic format", () => {
  test("the option format markdown passes antd a TacoMarkDown", () => {
    const { comp } = standInComp();
    const options = { format: "markdown" };
    showNotificationProgrammatic(["**b**", options], "info", comp);
    const result = antd.info.mock.calls[0][0].message;
    console.log("input", { text: "**b**", options }, "result", result);
    expect(result.type).toBe(TacoMarkDown);
  });

  test("without the option the component's format is used", () => {
    const text = standInComp();
    const markdown = standInComp({ textFormat: "markdown" });
    showNotificationProgrammatic(["**b**"], "info", text.comp);
    showNotificationProgrammatic(["**b**"], "info", markdown.comp);
    const [plain, rendered] = antd.info.mock.calls.map((call) => call[0].message);
    console.log("input", { componentFormats: ["text", "markdown"] }, "result", [plain, rendered]);
    expect(plain).toBe("**b**");
    expect(rendered.type).toBe(TacoMarkDown);
  });

  test("an unknown format shows nothing and throws", () => {
    const { comp } = standInComp();
    const options = { format: "html" };
    const error = thrownBy(() => showNotificationProgrammatic(["<b>x</b>", options], "info", comp));
    console.log("input", options, "result", String(error), "antd calls", antd.info.mock.calls.length);
    expect(error).toBeInstanceOf(InvalidToastTextFormatError);
    expect(antd.info).not.toHaveBeenCalled();
  });
});
