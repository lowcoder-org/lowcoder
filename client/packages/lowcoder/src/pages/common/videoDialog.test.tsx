import { render, fireEvent } from "@testing-library/react";
import { registerRestorer } from "test/teardown.test.helpers";
import VideoDialog from "./videoDialog";

const VIDEO_SRC = "https://videos.example.com/intro.mp4";
const DIALOG_TIMEOUT = 20000;

let play: jest.SpyInstance;
let pause: jest.SpyInstance;

beforeEach(() => {
  // jsdom does not implement media playback
  play = jest.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  pause = jest.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  registerRestorer(() => {
    play.mockRestore();
    pause.mockRestore();
  });
});

describe("VideoDialog", () => {
  it(
    "renders the video with the source and plays it when visible",
    () => {
      render(<VideoDialog videoSrc={VIDEO_SRC} visible={true} setVisible={jest.fn()} />);
      const video = document.getElementById("video") as HTMLVideoElement;
      expect(video).not.toBeNull();
      expect(video.getAttribute("src")).toBe(VIDEO_SRC);
      expect(play).toHaveBeenCalledTimes(1);
      expect(pause).not.toHaveBeenCalled();
    },
    DIALOG_TIMEOUT
  );

  it(
    "pauses the video when it becomes hidden",
    () => {
      const { rerender } = render(<VideoDialog videoSrc={VIDEO_SRC} visible={true} setVisible={jest.fn()} />);
      expect(pause).not.toHaveBeenCalled();
      rerender(<VideoDialog videoSrc={VIDEO_SRC} visible={false} setVisible={jest.fn()} />);
      expect(pause).toHaveBeenCalledTimes(1);
    },
    DIALOG_TIMEOUT
  );

  it(
    "renders no video while it is not visible",
    () => {
      render(<VideoDialog videoSrc={VIDEO_SRC} visible={false} setVisible={jest.fn()} />);
      expect(document.getElementById("video")).toBeNull();
      expect(play).not.toHaveBeenCalled();
    },
    DIALOG_TIMEOUT
  );

  it(
    "asks to hide when the close icon header is clicked",
    () => {
      const setVisible = jest.fn();
      render(<VideoDialog videoSrc={VIDEO_SRC} visible={true} setVisible={setVisible} />);
      const video = document.getElementById("video") as HTMLVideoElement;
      const header = video.previousElementSibling as HTMLElement;
      fireEvent.click(header);
      expect(setVisible).toHaveBeenCalledTimes(1);
      expect(setVisible).toHaveBeenCalledWith(false);
    },
    DIALOG_TIMEOUT
  );
});
