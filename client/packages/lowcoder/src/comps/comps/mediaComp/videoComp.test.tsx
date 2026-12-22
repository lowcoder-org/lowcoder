import { fireEvent, screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { VideoComp } from "comps/comps/mediaComp/videoComp";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";

jest.mock("copy-to-clipboard");

const SRC = "https://media.example/clip.mp4";
const POSTER = "https://media.example/poster.png";
const findVideo = async () => {
  await waitFor(() => expect(document.querySelector("video")).not.toBeNull());
  return document.querySelector("video") as HTMLVideoElement;
};

describe("VideoComp view", () => {
  it("mounts the source in a video element when autoplay is on (no poster)", async () => {
    await renderCompView(VideoComp, { src: { defaultValue: SRC }, poster: { defaultValue: POSTER }, autoPlay: true });
    const video = await findVideo();
    expect(video.getAttribute("src")).toBe(SRC);
  });

  it("shows the poster first and mounts the video element only after the poster is clicked", async () => {
    const user = setupUser();
    await renderCompView(VideoComp, { src: { defaultValue: SRC }, poster: { defaultValue: POSTER } });
    const preview = await waitFor(() => {
      const found = document.querySelector(".react-player__preview");
      if (!found) throw new Error("no poster yet");
      return found as HTMLElement;
    });
    expect(document.querySelector("video")).toBeNull();

    await user.click(preview);

    const video = await findVideo();
    expect(video.getAttribute("src")).toBe(SRC);
  });

  it("fires play, pause and ended as the element reports them", async () => {
    await renderCompView(VideoComp, {
      src: { defaultValue: SRC },
      autoPlay: true,
      onEvent: recordedEvents("play", "pause", "ended"),
    });
    const video = await findVideo();

    fireEvent.play(video);
    fireEvent.pause(video);
    fireEvent.ended(video);

    await waitFor(() => expect(firedEvents()).toEqual(["play", "pause", "ended"]));
  });

  it("fires load and records the duration when the player is ready", async () => {
    const rendered = await renderCompView(VideoComp, {
      src: { defaultValue: SRC },
      autoPlay: true,
      onEvent: recordedEvents("load"),
    });
    const video = await findVideo();
    Object.defineProperty(video, "duration", { configurable: true, value: 93 });

    // the player reports ready when the element can play
    fireEvent(video, new Event("canplay"));

    await waitFor(() => expect(firedEvents()).toEqual(["load"]));
    await rendered.settle();
    expect(rendered.comp().exposingValues.duration).toBe(93);
  });

  it("records the current time while the video progresses (the player polls once per second)", async () => {
    const rendered = await renderCompView(VideoComp, { src: { defaultValue: SRC }, autoPlay: true });
    const video = await findVideo();
    Object.defineProperty(video, "currentTime", { configurable: true, writable: true, value: 12 });
    Object.defineProperty(video, "duration", { configurable: true, value: 60 });
    fireEvent(video, new Event("canplay"));

    await waitFor(() => expect(rendered.comp().exposingValues.currentTimeStamp).toBe(12), { timeout: 4000 });
  });
});

describe("VideoComp model and property view", () => {
  it("exposes src, current time stamp and duration, and does not auto-size", async () => {
    const mounted = await mountComp(VideoComp, { src: { defaultValue: SRC } });
    const exposed = mounted.comp().exposingValues;
    expect(exposed.src).toBe(SRC);
    expect(exposed.currentTimeStamp).toBe(0);
    expect(exposed.duration).toBe(0);
    expect(mounted.comp().autoHeight()).toBe(false);
  });

  it("shows the advanced video settings in logic mode and none of them in layout mode", async () => {
    const logic = await renderPropertyView(VideoComp, {}, { editorModeStatus: "logic" });
    [trans("video.poster"), trans("video.volume"), trans("video.playbackRate"), trans("video.autoPlay"), trans("video.loop"), trans("video.controls")].forEach(
      (label) => expect(screen.getByText(label)).toBeInTheDocument()
    );
    logic.view.unmount();

    await renderPropertyView(VideoComp, {}, { editorModeStatus: "layout" });
    expect(screen.queryByText(trans("video.poster"))).toBeNull();
    expect(screen.getByText(trans("video.src"))).toBeInTheDocument();
  });
});
