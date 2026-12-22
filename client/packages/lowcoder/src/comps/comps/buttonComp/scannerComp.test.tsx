import { fireEvent, screen, waitFor, cleanup } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { ScannerComp } from "comps/comps/buttonComp/scannerComp";
import { renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";

jest.mock("copy-to-clipboard");
// The camera is the boundary: the real component opens `getUserMedia`. The stand-in renders the props the comp gave it and
// lets a test play what the decoder or the browser reports through them.
jest.mock("react-qr-barcode-scanner", () => {
  const React = require("react");
  return {
    __esModule: true,
    default: (props: any) =>
      React.createElement(
        "div",
        { "data-testid": "camera", "data-constraints": JSON.stringify(props.videoConstraints) },
        React.createElement("button", { onClick: () => props.onUpdate(null, { text: "A" }) }, "scan A"),
        React.createElement("button", { onClick: () => props.onUpdate(null, { text: "B" }) }, "scan B"),
        React.createElement("button", { onClick: () => props.onUpdate(null, null) }, "scan nothing"),
        React.createElement("button", { onClick: () => props.onError("camera denied") }, "fail text"),
        React.createElement(
          "button",
          { onClick: () => props.onError(new Error("getUserMedia is not implemented in this browser")) },
          "fail unsupported"
        ),
        React.createElement("button", { onClick: () => props.onError(new Error("device busy")) }, "fail error")
      ),
  };
});

const SCAN_TEXT = "Scan it";
const openScanner = async (value: object = {}) => {
  const user = setupUser();
  const rendered = await renderCompView(ScannerComp, { text: SCAN_TEXT, onEvent: recordedEvents("click", "success", "close"), ...value });
  await user.click(screen.getByRole("button", { name: SCAN_TEXT }));
  await screen.findByTestId("camera");
  return { user, rendered };
};
// the modal header draws the close icon as an svg (rendered as its file name in tests)
const closeIcon = () => screen.getByText("icon-close.svg").closest("div") as HTMLElement;
const scan = (label: string) => fireEvent.click(screen.getByRole("button", { name: label }));

describe("ScannerComp view", () => {
  it("opens the camera in a modal on click and fires the click event", async () => {
    await openScanner();
    expect(firedEvents()).toEqual(["click"]);
    expect(JSON.parse(screen.getByTestId("camera").dataset.constraints as string)).toEqual({ facingMode: "environment" });
  });

  it("a single scan stores the text, closes the modal and fires success once it is closed", async () => {
    const { rendered } = await openScanner();

    scan("scan A");

    await waitFor(() => expect(screen.queryByTestId("camera")).toBeNull());
    expect(rendered.comp().exposingValues.value).toBe("A");
    expect(rendered.comp().exposingValues.data).toEqual(["A"]);
    expect(firedEvents()).toEqual(["click", "success"]);
  });

  it("an empty decode result neither stores a value nor fires success", async () => {
    const { rendered } = await openScanner();

    scan("scan nothing");

    expect(screen.getByTestId("camera")).toBeInTheDocument();
    expect(rendered.comp().exposingValues.value).toBe("");
    expect(firedEvents()).toEqual(["click"]);
  });

  it("continuous mode with unique data keeps the modal open, ignores a repeat and fires success per new code", async () => {
    const { rendered } = await openScanner({ continuous: true });

    scan("scan A");
    scan("scan A");
    scan("scan B");

    expect(screen.getByTestId("camera")).toBeInTheDocument();
    expect(rendered.comp().exposingValues.value).toBe("B");
    expect(rendered.comp().exposingValues.data).toEqual(["A", "B"]);
    expect(firedEvents()).toEqual(["click", "success", "success"]);
  });

  it("continuous mode without unique data keeps every scan, repeats included", async () => {
    const { rendered } = await openScanner({ continuous: true, uniqueData: false });

    scan("scan A");
    scan("scan A");

    expect(rendered.comp().exposingValues.data).toEqual(["A", "A"]);
    expect(firedEvents()).toEqual(["click", "success", "success"]);
  });

  it("forgets earlier continuous scans when the scanner is opened again", async () => {
    const { user, rendered } = await openScanner({ continuous: true });
    scan("scan A");
    await user.click(closeIcon());
    await waitFor(() => expect(screen.queryByTestId("camera")).toBeNull());

    await user.click(screen.getByRole("button", { name: SCAN_TEXT }));
    await screen.findByTestId("camera");
    scan("scan A");

    expect(rendered.comp().exposingValues.data).toEqual(["A"]);
    expect(firedEvents()).toEqual(["click", "success", "close", "click", "success"]);
  });

  it("closing the modal fires close and removes the camera", async () => {
    const { user } = await openScanner();

    await user.click(closeIcon());

    await waitFor(() => expect(screen.queryByTestId("camera")).toBeNull());
    expect(firedEvents()).toEqual(["click", "close"]);
  });

  it.each([
    { button: "fail text", message: "camera denied" },
    { button: "fail unsupported", message: trans("scanner.errTip") },
    { button: "fail error", message: "device busy" },
  ])("shows the camera error from $button instead of the camera", async ({ button, message }) => {
    await openScanner();

    scan(button);

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByTestId("camera")).toBeNull();
  });

  it("lists the video inputs for a camera change and restarts the camera with the chosen device", async () => {
    const { user } = await openScanner();
    const enumerate = navigator.mediaDevices.enumerateDevices as jest.Mock;
    enumerate.mockResolvedValue([
      { kind: "videoinput", deviceId: "front-id", label: "Front camera" },
      { kind: "audioinput", deviceId: "mic-id", label: "Microphone" },
      { kind: "videoinput", deviceId: "back-id", label: "" },
    ]);
    registerRestorer(() => enumerate.mockReset());

    await user.click(screen.getByRole("button", { name: trans("scanner.changeCamera") }));
    const front = await screen.findByText("Front camera");
    const fallbackLabel = screen.getByText(trans("scanner.camera", { index: 2 }));
    expect(screen.queryByText("Microphone")).toBeNull();
    expect(fallbackLabel).toBeInTheDocument();

    await user.click(front);

    await waitFor(() =>
      expect(JSON.parse(screen.getByTestId("camera").dataset.constraints as string)).toEqual({ deviceId: { exact: "front-id" } })
    );
    expect(screen.queryByText("Front camera")).toBeNull();
  });

  it("does not open the scanner when disabled", async () => {
    await renderCompView(ScannerComp, { text: SCAN_TEXT, disabled: "true" });
    expect(screen.getByRole("button", { name: SCAN_TEXT })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: SCAN_TEXT }));

    expect(screen.queryByTestId("camera")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("ScannerComp property view", () => {
  it("shows the continuous options only after continuous is turned on", async () => {
    await renderPropertyView(ScannerComp, { continuous: false }, { editorModeStatus: "logic" });
    expect(screen.queryByText(trans("scanner.uniqueData"))).toBeNull();
    expect(screen.getByText(trans("scanner.maskClosable"))).toBeInTheDocument();
    cleanup();

    await renderPropertyView(ScannerComp, { continuous: true }, { editorModeStatus: "logic" });
    expect(screen.getByText(trans("scanner.uniqueData"))).toBeInTheDocument();
  });

  it.each([
    { mode: "logic" as const, shown: sectionNames.interaction, hidden: sectionNames.style },
    { mode: "layout" as const, shown: sectionNames.style, hidden: sectionNames.interaction },
  ])("shows only the $shown section in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(ScannerComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(shown).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).toBeNull();
  });
});
