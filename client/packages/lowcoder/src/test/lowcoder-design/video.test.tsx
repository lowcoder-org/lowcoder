import { render, screen, waitFor } from "@testing-library/react";
import { Container, Video, playIcon } from "lowcoder-design/src/components/video";

const AUDIO_URL = "https://media.example.test/clip.mp3";

describe("[video] helpers", () => {
  it("playIcon renders the play triangle", () => {
    render(playIcon());
    expect(screen.getByText("video-player-m.svg")).toBeInTheDocument();
  });

  it("Container wraps its content", () => {
    render(<Container>video box</Container>);
    expect(screen.getByText("video box")).toBeInTheDocument();
  });

  it("Video loads the lazy player for a url", async () => {
    render(<Video url={AUDIO_URL} />);
    await waitFor(() => expect(document.querySelector("audio, video")).not.toBeNull());
  });
});
