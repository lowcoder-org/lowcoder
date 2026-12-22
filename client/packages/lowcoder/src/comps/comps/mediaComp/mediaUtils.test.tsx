import { mediaMethods } from "comps/comps/mediaComp/mediaUtils";

type FakePlayer = Partial<Record<"play" | "pause" | "load", jest.Mock>>;
const methodNamed = (name: string) => {
  const found = mediaMethods().find((entry) => entry.method.name === name);
  if (!found) throw new Error(`no media method ${name}`);
  return found;
};
// the comp shape the methods read: refs set by the view (`viewRef.viewRef`, `containerRef.viewRef`)
const compWith = (player: FakePlayer | undefined, container?: HTMLElement) =>
  ({
    children: {
      viewRef: { viewRef: player ? { getInternalPlayer: () => player, seekTo: jest.fn() } : undefined },
      containerRef: { viewRef: container },
    },
  } as any);

describe("mediaMethods", () => {
  it("lists the exposed method names in order", () => {
    expect(mediaMethods().map((entry) => entry.method.name)).toEqual([
      "seekTo",
      "showPreview",
      "play",
      "pause",
      "load",
    ]);
  });

  it("play() starts the internal player and returns its promise", () => {
    const player = { play: jest.fn().mockReturnValue("started") };
    expect(methodNamed("play").execute(compWith(player), [])).toBe("started");
    expect(player.play).toHaveBeenCalledTimes(1);
  });

  it("play() clicks the preview element when the player is not created yet", () => {
    const container = document.createElement("div");
    const preview = document.createElement("div");
    preview.className = "react-player__preview";
    const clicked = jest.fn();
    preview.addEventListener("click", clicked);
    container.appendChild(preview);

    methodNamed("play").execute(compWith(undefined, container), []);

    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it("play() does nothing when there is neither a player nor a preview", () => {
    expect(() => methodNamed("play").execute(compWith(undefined, document.createElement("div")), [])).not.toThrow();
    expect(() => methodNamed("play").execute(compWith(undefined), [])).not.toThrow();
  });

  it("play() falls back to the preview when the internal player cannot play", () => {
    const container = document.createElement("div");
    const preview = document.createElement("div");
    preview.className = "react-player__preview";
    const clicked = jest.fn();
    preview.addEventListener("click", clicked);
    container.appendChild(preview);

    methodNamed("play").execute(compWith({}, container), []);

    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it.each(["pause", "load"] as const)("%s() calls the internal player's method when it has one", (name) => {
    const player = { [name]: jest.fn() } as FakePlayer;
    methodNamed(name).execute(compWith(player), []);
    expect(player[name]).toHaveBeenCalledTimes(1);
  });

  it.each(["pause", "load"] as const)("%s() ignores a missing player or a player without the method", (name) => {
    expect(() => methodNamed(name).execute(compWith(undefined), [])).not.toThrow();
    expect(() => methodNamed(name).execute(compWith({}), [])).not.toThrow();
  });

  it("seekTo forwards its amount to the player", () => {
    const comp = compWith({ play: jest.fn() });
    methodNamed("seekTo").execute(comp, [42]);
    expect(comp.children.viewRef.viewRef.seekTo).toHaveBeenCalledWith(42);
  });
});
