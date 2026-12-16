import { act, screen, waitFor } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { SignatureComp } from "comps/comps/signatureComp";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents, stubResizeObserverWithSize } from "test/displayComps/displayComps.test.helpers";

jest.mock("copy-to-clipboard");
// The drawing surface (a canvas the user paints on with a pointer) is the boundary. The stand-in keeps the strokes in memory,
// reports them as the real component's `toData` / `fromData` / `toDataURL` / `clear` do, and lets a test begin and end a stroke.
jest.mock("react-signature-canvas", () => {
  const React = require("react");
  const calls: string[] = [];
  const Canvas = React.forwardRef((props: any, ref: any) => {
    const strokes = React.useRef([] as unknown[]);
    React.useImperativeHandle(ref, () => ({
      toData: () => strokes.current,
      fromData: (data: unknown[]) => {
        strokes.current = data;
        calls.push("fromData");
      },
      clear: () => {
        strokes.current = [];
        calls.push("clear");
      },
      toDataURL: () => `data:image/png;strokes=${strokes.current.length}`,
    }));
    return React.createElement(
      "div",
      {
        "data-testid": "canvas",
        "data-pen": props.penColor,
        "data-width": props.canvasProps.width,
        "data-height": props.canvasProps.height,
      },
      React.createElement("button", { onClick: () => props.onBegin() }, "pointer down"),
      React.createElement(
        "button",
        {
          onClick: () => {
            strokes.current = [...strokes.current, { points: [] }];
            props.onEnd();
          },
        },
        "pointer up"
      )
    );
  });
  return { __esModule: true, default: Canvas, __calls: calls };
});

const canvasCalls = (): string[] => require("react-signature-canvas").__calls;
const SIZE = { width: 320, height: 160 };

beforeEach(() => {
  canvasCalls().splice(0);
});

const waitForCanvas = () => screen.findByTestId("canvas");
const press = async (user: ReturnType<typeof setupUser>, label: string) => user.click(screen.getByRole("button", { name: label }));
const undoIcon = () => document.querySelector(".footer .anticon:first-child svg, .footer > span svg") as SVGElement;
const clearIcon = () => document.querySelector(".footer .anticon-delete") as HTMLElement;

describe("SignatureComp view", () => {
  it("shows the tips until a stroke begins, and not after", async () => {
    const user = setupUser();
    await renderCompView(SignatureComp, { tips: "Sign please" });
    await waitForCanvas();
    expect(screen.getByText("Sign please")).toBeInTheDocument();

    await press(user, "pointer down");

    expect(screen.queryByText("Sign please")).toBeNull();
  });

  it("stores the drawing as an image url after a stroke and fires change", async () => {
    const user = setupUser();
    const rendered = await renderCompView(SignatureComp, { onEvent: recordedEvents("change") });
    await waitForCanvas();

    await press(user, "pointer down");
    await press(user, "pointer up");
    await rendered.settle();

    expect(rendered.comp().exposingValues.value).toBe("data:image/png;strokes=1");
    expect(firedEvents()).toEqual(["change"]);
    expect(screen.queryByText(trans("signature.signHere"))).toBeNull();
  });

  it("clears the drawing with the clear icon and shows the tips again", async () => {
    const user = setupUser();
    const rendered = await renderCompView(SignatureComp, { onEvent: recordedEvents("change") });
    await waitForCanvas();
    await press(user, "pointer down");
    await press(user, "pointer up");
    await rendered.settle();

    await user.click(clearIcon());
    await rendered.settle();

    expect(rendered.comp().exposingValues.value).toBe("");
    expect(canvasCalls()).toContain("clear");
    expect(screen.getByText(trans("signature.signHere"))).toBeInTheDocument();
    expect(firedEvents()).toEqual(["change", "change"]);
  });

  it("undoes the last stroke and keeps the earlier ones", async () => {
    const user = setupUser();
    const rendered = await renderCompView(SignatureComp, { onEvent: recordedEvents("change") });
    await waitForCanvas();
    for (let stroke = 0; stroke < 2; stroke++) {
      await press(user, "pointer down");
      await press(user, "pointer up");
    }
    await rendered.settle();
    expect(rendered.comp().exposingValues.value).toBe("data:image/png;strokes=2");

    await user.click(undoIcon());
    await rendered.settle();

    expect(rendered.comp().exposingValues.value).toBe("data:image/png;strokes=1");
    expect(canvasCalls()).toContain("fromData");
  });

  it("undoing the only stroke leaves an empty value", async () => {
    const user = setupUser();
    const rendered = await renderCompView(SignatureComp, {});
    await waitForCanvas();
    await press(user, "pointer down");
    await press(user, "pointer up");
    await rendered.settle();

    await user.click(undoIcon());
    await rendered.settle();

    expect(rendered.comp().exposingValues.value).toBe("");
  });

  it("does nothing on undo when there is nothing drawn", async () => {
    const user = setupUser();
    await renderCompView(SignatureComp, { onEvent: recordedEvents("change") });
    await waitForCanvas();

    await user.click(undoIcon());

    expect(firedEvents()).toEqual([]);
    expect(canvasCalls()).not.toContain("fromData");
  });

  it.each([
    { showUndo: false, showClear: true, undo: false, clear: true },
    { showUndo: true, showClear: false, undo: true, clear: false },
    { showUndo: false, showClear: false, undo: false, clear: false },
  ])("draws the footer icons per settings %j", async ({ showUndo, showClear, undo, clear }) => {
    await renderCompView(SignatureComp, { showUndo, showClear });
    await waitForCanvas();
    expect(document.querySelector(".footer .anticon-delete") !== null).toBe(clear);
    expect(document.querySelectorAll(".footer > span.anticon:not(.anticon-delete)").length).toBe(Number(undo));
    expect(document.querySelector(".footer") !== null).toBe(undo || clear);
  });

  it("passes the pen colour and the measured size to the canvas", async () => {
    const reportSize = stubResizeObserverWithSize();
    await renderCompView(SignatureComp, { inputFieldStyle: { pen: "#cc0000" } });
    const canvas = await waitForCanvas();
    expect(canvas).toHaveAttribute("data-pen", "#CC0000");
    expect(canvas).toHaveAttribute("data-width", "0");

    reportSize(SIZE);

    await waitFor(() => {
      expect(screen.getByTestId("canvas")).toHaveAttribute("data-width", String(SIZE.width));
      expect(screen.getByTestId("canvas")).toHaveAttribute("data-height", String(SIZE.height));
    });
  });

  it("ignores a resize report without a height", async () => {
    const reportSize = stubResizeObserverWithSize();
    await renderCompView(SignatureComp, {});
    await waitForCanvas();

    reportSize({ width: 300, height: 0 });

    expect(screen.getByTestId("canvas")).toHaveAttribute("data-width", "0");
  });

  it("keeps the browser from starting a text selection on mouse down inside the drawing area", async () => {
    await renderCompView(SignatureComp, {});
    const canvas = await waitForCanvas();
    const event = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    act(() => {
      canvas.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
  });
});

describe("SignatureComp model and property view", () => {
  it("exposes an empty value and never sizes automatically", async () => {
    const mounted = await mountComp(SignatureComp, {});
    expect(mounted.comp().exposingValues.value).toBe("");
    expect(mounted.comp().autoHeight()).toBe(false);
  });

  it.each([
    { mode: "logic" as const, shown: sectionNames.interaction, hidden: sectionNames.style },
    { mode: "layout" as const, shown: sectionNames.style, hidden: sectionNames.interaction },
  ])("shows only $shown in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(SignatureComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(shown).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).toBeNull();
  });
});
