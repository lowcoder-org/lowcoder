import { createRef } from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import type ReactPlayer from "react-player";
import { TacoAudio } from "lowcoder-design/src/components/audio";

const AUDIO_URL = "https://media.example.test/clip.mp3";

async function audioElement() {
  await waitFor(() => expect(document.querySelector("audio")).not.toBeNull());
  return document.querySelector("audio") as HTMLAudioElement;
}

describe("[TacoAudio]", () => {
  it("loads the player lazily and plays the url as audio with controls", async () => {
    render(<TacoAudio url={AUDIO_URL} />);
    const audio = await audioElement();
    expect(audio).toHaveAttribute("src", AUDIO_URL);
    expect(audio).toHaveAttribute("controls");
    expect(audio).toHaveAttribute("controlslist", "nofullscreen nodownload noremoteplayback noplaybackrate");
  });

  it("loops when asked", async () => {
    render(<TacoAudio url={AUDIO_URL} loop />);
    expect(await audioElement()).toHaveProperty("loop", true);
  });

  it("reports play, pause and end events of the element, and tolerates missing handlers", async () => {
    const onPlay = jest.fn();
    const onPause = jest.fn();
    const onEnded = jest.fn();
    const { unmount } = render(<TacoAudio url={AUDIO_URL} onPlay={onPlay} onPause={onPause} onEnded={onEnded} />);
    const audio = await audioElement();
    act(() => {
      fireEvent.play(audio);
    });
    expect(onPlay).toHaveBeenCalledTimes(1);
    act(() => {
      fireEvent.pause(audio);
    });
    expect(onPause).toHaveBeenCalledTimes(1);
    act(() => {
      fireEvent.ended(audio);
    });
    expect(onEnded).toHaveBeenCalledTimes(1);
    unmount();

    render(<TacoAudio url={AUDIO_URL} />);
    const bare = await audioElement();
    act(() => {
      fireEvent.play(bare);
      fireEvent.pause(bare);
      fireEvent.ended(bare);
    });
    expect(bare).toBeInTheDocument();
  });

  it("hands the player to audioRef", async () => {
    const ref = createRef<ReactPlayer>();
    render(<TacoAudio url={AUDIO_URL} audioRef={ref} />);
    await audioElement();
    expect(ref.current).not.toBeNull();
  });
});
