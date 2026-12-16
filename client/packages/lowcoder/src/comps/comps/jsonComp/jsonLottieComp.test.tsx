import { act, screen, waitFor } from "@testing-library/react";
import { customAction } from "lowcoder-core";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { evalAndReduceWithExposing } from "comps/utils";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { stubElementSizes, stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { createEventRecorder } from "test/inputComps/selectInput.test.helpers";
import { JsonLottieComp } from "./jsonLottieComp";
import { defaultLottie } from "./jsonConstants";

// `@lottiefiles/dotlottie-react` renders a canvas through a WebAssembly player (it fetches its wasm over the network and
// draws with a 2d/webgl context), none of which jsdom has: the real module only logs "wasm streaming compile failed".
// It is replaced here by a player with the same props and the same ref object (`dotLottieRefCallback`), so the comp's own
// wiring of props, events and methods is what the tests exercise. The fake player's `emit` plays the part of the engine.
type MockDotLottie = {
  listeners: Record<string, Array<() => void>>;
  addEventListener: jest.Mock;
  removeEventListener: jest.Mock;
  setLayout: jest.Mock;
  resize: jest.Mock;
  setFrame: jest.Mock;
  play: jest.Mock;
  pause: jest.Mock;
  stop: jest.Mock;
  /** The frame count of the animation, as the engine reports it. */
  totalFrames: number;
  emit: (name: string) => void;
};

jest.mock("@lottiefiles/dotlottie-react", () => {
  const React = require("react");
  const mockCreated: MockDotLottie[] = [];
  const mockPlayerProps: any[] = [];
  function createPlayer(data: any): MockDotLottie {
    const listeners: MockDotLottie["listeners"] = {};
    const player: MockDotLottie = {
      listeners,
      addEventListener: jest.fn((name: string, handler: () => void) => {
        (listeners[name] ||= []).push(handler);
      }),
      removeEventListener: jest.fn((name: string, handler: () => void) => {
        listeners[name] = (listeners[name] || []).filter((h) => h !== handler);
      }),
      setLayout: jest.fn(),
      resize: jest.fn(),
      setFrame: jest.fn(),
      play: jest.fn(),
      pause: jest.fn(),
      stop: jest.fn(),
      totalFrames: data ? data.op - (data.ip || 0) : 0,
      emit: (name: string) => (listeners[name] || []).forEach((h) => h()),
    };
    mockCreated.push(player);
    return player;
  }
  function DotLottieReact(props: any) {
    React.useEffect(() => {
      mockPlayerProps.push(props);
      props.dotLottieRefCallback(createPlayer(props.data));
    }, []);
    return React.createElement("div", {
      "data-testid": "dotlottie",
      onMouseEnter: props.onMouseEnter,
      onMouseLeave: props.onMouseLeave,
    });
  }
  return { DotLottieReact, __created: mockCreated, __props: mockPlayerProps };
});

const { __created: created, __props: playerProps } = jest.requireMock("@lottiefiles/dotlottie-react") as {
  __created: MockDotLottie[];
  __props: any[];
};

const RECORDER = "__jsonLottieTestRecord";
const CLICK_WINDOW_MS = 300;
const SAMPLE = { v: "5.8.1", fr: 30, nm: "sample", layers: [] };
const SAMPLE_EXPRESSION = `{{${JSON.stringify(SAMPLE)}}}`;
const SHORT_LAST_FRAME = 43;
const SHORT = { v: "5.8.1", fr: 30, ip: 0, op: SHORT_LAST_FRAME, w: 100, h: 100, nm: "short", layers: [] };
const SHORT_EXPRESSION = `{{${JSON.stringify(SHORT)}}}`;
const ASSET_URL = "https://example.test/animation.lottie";
const execute = (methodName: string, ...params: any[]) => customAction({ type: "execute", methodName, params }, false);
const player = async () => {
  await waitFor(() => expect(created.length).toBeGreaterThan(0));
  return created[created.length - 1];
};
const lastProps = () => playerProps[playerProps.length - 1];

beforeEach(() => {
  created.length = 0;
  playerProps.length = 0;
  stubMatchMedia(false);
});

describe("JsonLottieComp model", () => {
  it("a comp created without data holds the sample animation and a square aspect ratio", () => {
    const comp: any = evalAndReduceWithExposing(new JsonLottieComp({ dispatch: () => {} }));
    expect(comp.exposingValues.value).toEqual(defaultLottie);
    expect(comp.children.aspectRatio.getView()).toBe("1/1");
    expect(comp.children.width.getView()).toBe(100);
    expect(comp.children.height.getView()).toBe(100);
  });

  it("reports autoHeight from its control", async () => {
    const auto: any = (await mountComp(JsonLottieComp, { autoHeight: "auto" })).comp();
    const fixed: any = (await mountComp(JsonLottieComp, { autoHeight: "fixed" })).comp();
    expect(auto.autoHeight()).toBe(true);
    expect(fixed.autoHeight()).toBe(false);
  });

  it("lists play, pause and stop as methods", async () => {
    const comp: any = (await mountComp(JsonLottieComp, {})).comp();
    expect(comp.getMethodConfig().map((m: any) => m.name)).toEqual(["play", "pause", "stop"]);
  });

  it("running a method before the player exists does nothing", async () => {
    const mounted = await mountComp(JsonLottieComp, {});
    expect(() => mounted.dispatch(execute("play") as any)).not.toThrow();
  });
});

describe("JsonLottieComp view", () => {
  it("hands the json, speed, loop and autoplay to the player in the standard mode", async () => {
    stubElementSizes();
    await renderCompView(JsonLottieComp, { value: SAMPLE_EXPRESSION, speed: "2", loop: "endless", animationStart: "auto", aspectRatio: "4/3" });
    await player();
    expect(lastProps()).toMatchObject({ data: SAMPLE, src: undefined, speed: 2, loop: true, autoplay: true, style: { aspectRatio: "4/3" } });
  });

  it("plays once and not automatically for a single play started on hover", async () => {
    stubElementSizes();
    await renderCompView(JsonLottieComp, { value: SAMPLE_EXPRESSION, loop: "single", animationStart: "hover" });
    await player();
    expect(lastProps()).toMatchObject({ loop: false, autoplay: false });
  });

  it("hands the asset url instead of the json in the asset library mode", async () => {
    stubElementSizes();
    await renderCompView(JsonLottieComp, { sourceMode: "asset-library", iconScoutAsset: { value: ASSET_URL }, value: SAMPLE_EXPRESSION });
    await player();
    expect(lastProps().data).toBeUndefined();
    expect(lastProps().src).toBe(ASSET_URL);
  });

  it("plays on mouse enter and pauses on mouse leave when it starts on hover", async () => {
    stubElementSizes();
    const user = setupUser();
    await renderCompView(JsonLottieComp, { value: SAMPLE_EXPRESSION, animationStart: "hover" });
    const lottie = await player();
    await waitFor(() => expect(lottie.addEventListener).toHaveBeenCalled());
    await user.hover(screen.getByTestId("dotlottie"));
    await waitFor(() => expect(lottie.play).toHaveBeenCalledTimes(1));
    await user.unhover(screen.getByTestId("dotlottie"));
    expect(lottie.pause).toHaveBeenCalledTimes(1);
  });

  it("ignores the mouse when it starts automatically", async () => {
    stubElementSizes();
    const user = setupUser();
    await renderCompView(JsonLottieComp, { value: SAMPLE_EXPRESSION, animationStart: "auto" });
    const lottie = await player();
    await user.hover(screen.getByTestId("dotlottie"));
    await user.unhover(screen.getByTestId("dotlottie"));
    expect(lottie.play).not.toHaveBeenCalled();
    expect(lottie.pause).not.toHaveBeenCalled();
  });

  it("records the player's load, play, pause, stop and complete events", async () => {
    stubElementSizes();
    const recorder = createEventRecorder(RECORDER);
    await renderCompView(JsonLottieComp, { value: SAMPLE_EXPRESSION, onEvent: recorder.dsl("load", "play", "pause", "stop", "complete") });
    const lottie = await player();
    await waitFor(() => expect(lottie.listeners.load).toHaveLength(1));
    ["load", "play", "pause", "stop", "complete"].forEach((name) => act(() => lottie.emit(name)));
    await waitFor(() => expect(recorder.names()).toEqual(["load", "play", "pause", "stop", "complete"]));
  });

  it("does not move to another frame on complete when keepLastFrame is off", async () => {
    stubElementSizes();
    await renderCompView(JsonLottieComp, { value: SAMPLE_EXPRESSION, keepLastFrame: false });
    const dropping = await player();
    await waitFor(() => expect(dropping.listeners.complete).toHaveLength(1));
    act(() => dropping.emit("complete"));
    expect(dropping.setFrame).not.toHaveBeenCalled();
  });

  it("removes its listeners from the player when the view is unmounted", async () => {
    stubElementSizes();
    const rendered = await renderCompView(JsonLottieComp, { value: SAMPLE_EXPRESSION });
    const lottie = await player();
    await waitFor(() => expect(lottie.listeners.load).toHaveLength(1));
    rendered.unmount();
    expect(Object.values(lottie.listeners).flat()).toEqual([]);
  });

  it("lays the animation out with the fit and align settings and again when the box is resized", async () => {
    const sizes = stubElementSizes();
    await renderCompView(JsonLottieComp, { value: SAMPLE_EXPRESSION, fit: "cover", align: "1,0" });
    const lottie = await player();
    await waitFor(() => expect(lottie.setLayout).toHaveBeenCalledWith({ fit: "cover", align: [1, 0] }));
    const resizes = lottie.resize.mock.calls.length;
    sizes.resize(screen.getByTestId("dotlottie").parentElement!.parentElement!, 321);
    await waitFor(() => expect(lottie.resize.mock.calls.length).toBeGreaterThan(resizes));
  });

  it("starts the player's methods through the exposed play, pause and stop", async () => {
    stubElementSizes();
    const rendered = await renderCompView(JsonLottieComp, { value: SAMPLE_EXPRESSION });
    const lottie = await player();
    await waitFor(() => expect(rendered.comp().children.dotLottieRef.getView()).toBe(lottie));
    for (const name of ["play", "pause", "stop"] as const) {
      await act(async () => {
        rendered.dispatch(execute(name) as any);
      });
      expect(lottie[name]).toHaveBeenCalledTimes(1);
    }
  });

  it("records click, and double click instead of click, on the animation", async () => {
    stubElementSizes();
    jest.useFakeTimers();
    try {
      const user = setupUser({ fakeTimers: true });
      const recorder = createEventRecorder(RECORDER);
      await renderCompView(JsonLottieComp, { value: SAMPLE_EXPRESSION, onEvent: recorder.dsl("click", "doubleClick") });
      await player();
      const target = screen.getByTestId("dotlottie");

      await user.click(target);
      act(() => {
        jest.advanceTimersByTime(CLICK_WINDOW_MS);
      });
      expect(recorder.names()).toEqual(["click"]);

      await user.click(target);
      await user.click(target);
      act(() => {
        jest.advanceTimersByTime(CLICK_WINDOW_MS * 2);
      });
      expect(recorder.names()).toEqual(["click", "doubleClick"]);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("JsonLottieComp keepLastFrame", () => {
  let lottie: MockDotLottie;

  beforeEach(async () => {
    stubElementSizes();
    await renderCompView(JsonLottieComp, { value: SHORT_EXPRESSION, keepLastFrame: true });
    lottie = await player();
    await waitFor(() => expect(lottie.listeners.complete).toHaveLength(1));
    act(() => lottie.emit("complete"));
  });

  it("sets a frame once when the animation completes", () => {
    expect(lottie.setFrame).toHaveBeenCalledTimes(1);
  });

  // COV-DEF-044: keepLastFrame jumps to the hard-coded frame 100, not the animation's own last frame (plans/coverage-defects.md)
  it.failing("COV-DEF-044 holds the animation's own last frame", () => {
    expect(lottie.totalFrames).toBe(SHORT_LAST_FRAME);
    // the final seekable frame of a 0..43 animation is 42; either 42 or 43 is the animation's own end
    const frame = lottie.setFrame.mock.calls[0][0];
    console.log("[JsonLottieComp] frame set on complete", frame);
    expect(frame).toBeGreaterThanOrEqual(SHORT_LAST_FRAME - 1);
    expect(frame).toBeLessThanOrEqual(SHORT_LAST_FRAME);
  });
});

describe("JsonLottieComp property view", () => {
  it("shows the lottie json field in the standard mode and not the source mode switch", async () => {
    await renderPropertyView(JsonLottieComp, {}, { editorModeStatus: "both" });
    expect(screen.queryAllByText(trans("jsonLottie.lottieJson")).length).toBeGreaterThan(0);
    expect(screen.queryAllByText("Asset Library")).toHaveLength(0);
  });

  it("shows the source mode switch in the asset library mode", async () => {
    await renderPropertyView(JsonLottieComp, { sourceMode: "asset-library" }, { editorModeStatus: "both" });
    const selected = document.querySelector(".ant-segmented-item-selected");
    expect(selected?.textContent).toBe("Asset Library");
    // the json field (a code editor labelled "Lottie JSON") is not offered, only the switch's own segment carries that text
    expect(screen.queryAllByText(trans("jsonLottie.lottieJson"))).toHaveLength(1);
  });

  it("shows the playback fields in the logic mode only", async () => {
    await renderPropertyView(JsonLottieComp, {}, { editorModeStatus: "logic" });
    [trans("jsonLottie.speed"), trans("jsonLottie.loop"), trans("jsonLottie.animationStart"), trans("jsonLottie.keepLastFrame")].forEach((label) =>
      expect(screen.queryAllByText(label).length).toBeGreaterThan(0)
    );
    expect(screen.queryAllByText(trans("jsonLottie.fit"))).toHaveLength(0);
    expect(screen.queryAllByText(sectionNames.style)).toHaveLength(0);
  });

  it("shows the layout and style fields in the layout mode only", async () => {
    await renderPropertyView(JsonLottieComp, {}, { editorModeStatus: "layout" });
    [trans("jsonLottie.fit"), trans("jsonLottie.align"), trans("style.aspectRatio"), sectionNames.style, sectionNames.animationStyle].forEach((label) =>
      expect(screen.queryAllByText(label).length).toBeGreaterThan(0)
    );
    expect(screen.queryAllByText(trans("jsonLottie.speed"))).toHaveLength(0);
  });
});
