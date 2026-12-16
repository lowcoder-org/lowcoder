// ImageCaptureModal opens the camera in a modal, previews a screenshot and hands it to the caller. The camera is the boundary
// (the real `react-webcam` opens getUserMedia, which jsdom has not): its stand-in below renders the constraints the modal gave
// it, answers getScreenshot with a fixed image and lets a test play what the browser reports through onUserMediaError.
// `navigator.mediaDevices.enumerateDevices` (the list of cameras) is stubbed on the navigator and restored.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { restoreProperty } from "test/teardown.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { ImageCaptureModal } from "./ImageCaptureModal";
import type { CaptureResolution } from "./fileComp";

const SCREENSHOT = "data:image/jpeg;base64,SCREENSHOT";

jest.mock("react-webcam", () => {
  const React = require("react");
  const Webcam = React.forwardRef((props: any, ref: any) => {
    React.useImperativeHandle(ref, () => ({ getScreenshot: () => "data:image/jpeg;base64,SCREENSHOT" }));
    return React.createElement(
      "div",
      { "data-testid": "camera", "data-constraints": JSON.stringify(props.videoConstraints) },
      React.createElement("button", { onClick: () => props.onUserMediaError("camera denied") }, "fail text"),
      React.createElement("button", { onClick: () => props.onUserMediaError(new Error("getUserMedia is not implemented in this browser")) }, "fail unsupported"),
      React.createElement("button", { onClick: () => props.onUserMediaError(new Error("device busy")) }, "fail error")
    );
  });
  return { __esModule: true, default: Webcam };
});

const CAPTURE = trans("file.capture");
const USE_PHOTO = trans("file.usePhoto");
const RETAKE = trans("file.retakePhoto");
const CHANGE_CAMERA = trans("scanner.changeCamera");

function stubCameras(devices: Array<{ kind: string; label: string; deviceId: string }>) {
  restoreProperty(navigator, "mediaDevices", Object.getOwnPropertyDescriptor(navigator, "mediaDevices"));
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { enumerateDevices: jest.fn().mockResolvedValue(devices) },
  });
}

type Props = Partial<React.ComponentProps<typeof ImageCaptureModal>>;
function mount(props: Props = {}) {
  const onModalClose = jest.fn();
  const onImageCapture = jest.fn();
  const full = { showModal: true, onModalClose, onImageCapture, ...props };
  const view = render(<ImageCaptureModal {...full} />);
  return { ...view, onModalClose, onImageCapture, update: (next: Props) => view.rerender(<ImageCaptureModal {...full} {...next} />) };
}
const constraints = async () => JSON.parse((await screen.findByTestId("camera")).getAttribute("data-constraints")!);

beforeEach(() => stubMatchMedia(false));

describe("ImageCaptureModal", () => {
  it("renders nothing of the camera while the modal is closed", () => {
    mount({ showModal: false });
    expect(screen.queryByTestId("camera")).toBeNull();
  });

  it("asks the rear camera by default and an exact one after it was chosen, together with the resolution", async () => {
    const user = setupUser();
    stubCameras([
      { kind: "videoinput", label: "Front", deviceId: "front-id" },
      { kind: "audioinput", label: "Mic", deviceId: "mic-id" },
      { kind: "videoinput", label: "", deviceId: "back-id" },
    ]);
    mount({ captureResolution: "720p" });
    expect(await constraints()).toEqual({ facingMode: "environment", width: 1280, height: 720 });
    await user.click(screen.getByRole("button", { name: CHANGE_CAMERA }));
    // the list holds the video inputs only; a camera without a label is named by its position
    const items = await screen.findAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual(["Front", trans("scanner.camera", { index: 2 })]);
    await user.click(items[1]);
    await waitFor(async () => expect(await constraints()).toEqual({ deviceId: { exact: "back-id" }, width: 1280, height: 720 }));
  });

  it.each<[CaptureResolution | undefined, object]>([
    [undefined, { facingMode: "environment" }],
    ["auto", { facingMode: "environment" }],
    ["480p", { facingMode: "environment", width: 640, height: 480 }],
    ["1080p", { facingMode: "environment", width: 1920, height: 1080 }],
  ])("uses the resolution %s", async (resolution, expected) => {
    mount({ captureResolution: resolution });
    expect(await constraints()).toEqual(expected);
  });

  it("previews the screenshot with use and retake, and a retake shows the camera again", async () => {
    const user = setupUser();
    const { onImageCapture } = mount();
    await screen.findByTestId("camera");
    await user.click(screen.getByRole("button", { name: CAPTURE }));
    expect(screen.getByAltText("webcam")).toHaveAttribute("src", SCREENSHOT);
    expect(screen.queryByTestId("camera")).toBeNull();
    await user.click(screen.getByRole("button", { name: RETAKE }));
    expect(await screen.findByTestId("camera")).toBeInTheDocument();
    expect(onImageCapture).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: CAPTURE }));
    await user.click(screen.getByRole("button", { name: USE_PHOTO }));
    expect(onImageCapture).toHaveBeenCalledWith(SCREENSHOT);
  });

  it.each([
    { button: "fail text", message: "camera denied" },
    { button: "fail unsupported", message: trans("scanner.errTip") },
    { button: "fail error", message: "device busy" },
  ])("shows '$message' when the camera reports $button", async ({ button, message }) => {
    mount();
    fireEvent.click(await screen.findByRole("button", { name: button }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByTestId("camera")).toBeNull();
  });

  it("clears the error of the previous opening when the same modal opens again", async () => {
    const { update } = mount();
    fireEvent.click(await screen.findByRole("button", { name: "fail text" }));
    await screen.findByText("camera denied");
    update({ showModal: false });
    update({ showModal: true });
    expect(await screen.findByTestId("camera")).toBeInTheDocument();
    expect(screen.queryByText("camera denied")).toBeNull();
  });

  it("tells the caller when the modal is closed", async () => {
    const user = setupUser();
    const { onModalClose } = mount();
    await screen.findByTestId("camera");
    // the modal header draws the close icon as an svg (rendered as its file name in tests)
    await user.click(screen.getByText("icon-close.svg").closest("div") as HTMLElement);
    await waitFor(() => expect(onModalClose).toHaveBeenCalled());
  });
});
