import { fireEvent, screen, waitFor } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { AudioComp } from "comps/comps/mediaComp/audioComp";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";

jest.mock("copy-to-clipboard");

const SRC = "https://media.example/clip.mp3";
const findAudio = async () => {
  await waitFor(() => expect(document.querySelector("audio")).not.toBeNull());
  return document.querySelector("audio") as HTMLAudioElement;
};

describe("AudioComp view", () => {
  it("mounts the configured source in an audio element", async () => {
    await renderCompView(AudioComp, { src: { defaultValue: SRC } });
    const audio = await findAudio();
    expect(audio.getAttribute("src")).toBe(SRC);
  });

  it("fires play, pause and ended as the element reports them", async () => {
    await renderCompView(AudioComp, { src: { defaultValue: SRC }, onEvent: recordedEvents("play", "pause", "ended") });
    const audio = await findAudio();

    fireEvent.play(audio);
    fireEvent.pause(audio);
    fireEvent.ended(audio);

    await waitFor(() => expect(firedEvents()).toEqual(["play", "pause", "ended"]));
  });

  it("passes loop to the element", async () => {
    await renderCompView(AudioComp, { src: { defaultValue: SRC }, loop: true });
    const audio = await findAudio();
    expect(audio.loop).toBe(true);
  });
});

describe("AudioComp model and property view", () => {
  it("exposes the source", async () => {
    const mounted = await mountComp(AudioComp, { src: { defaultValue: SRC } });
    expect(mounted.comp().exposingValues.src).toBe(SRC);
  });

  it("exposes play, pause, load, seekTo and showPreview as methods", async () => {
    const mounted = await mountComp(AudioComp, { src: { defaultValue: SRC } });
    const names = (mounted.comp() as unknown as { getMethodConfig(): Array<{ name: string }> }).getMethodConfig().map((method: { name: string }) => method.name);
    expect(names).toEqual(expect.arrayContaining(["play", "pause", "load", "seekTo", "showPreview"]));
  });

  it.each([
    { mode: "logic" as const, shown: trans("audio.autoPlay"), hidden: null },
    { mode: "layout" as const, shown: null, hidden: trans("audio.autoPlay") },
  ])("shows the interaction settings only in logic or both mode ($mode)", async ({ mode, shown, hidden }) => {
    await renderPropertyView(AudioComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(sectionNames.style).length).toBeGreaterThan(0);
    if (shown) expect(screen.getByText(shown)).toBeInTheDocument();
    if (hidden) expect(screen.queryByText(hidden)).toBeNull();
  });
});
