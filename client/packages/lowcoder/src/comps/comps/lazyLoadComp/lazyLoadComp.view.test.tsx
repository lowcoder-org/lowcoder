import { act, render, screen, waitFor } from "@testing-library/react";
import log from "loglevel";
import { TextComp } from "comps/comps/textComp";
import { ThemeContext } from "comps/utils/themeContext";
import { renderCompView } from "test/compHarness.test.helpers";
import { lazyLoadComp } from "./lazyLoadComp";

const SHOWING_INDICATORS = { theme: { showComponentLoadingIndicators: true } } as any;
const HIDING_INDICATORS = { theme: { showComponentLoadingIndicators: false } } as any;

/** A loader that the test settles by hand. */
function pendingLoader<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject, loader: () => promise as Promise<any> };
}

function newComp(Comp: ReturnType<typeof lazyLoadComp>, value?: any) {
  return new Comp({ dispatch: () => {}, value }) as any;
}

describe("lazy loaded comp: the view while it loads", () => {
  it("shows a skeleton when the theme asks for loading indicators", async () => {
    const pending = pendingLoader<any>();
    const Comp = lazyLoadComp("Text", "x", pending.loader);
    render(<ThemeContext.Provider value={SHOWING_INDICATORS}>{newComp(Comp).getView()}</ThemeContext.Provider>);
    expect(document.querySelector(".ant-skeleton")).toBeTruthy();
  });

  it("shows nothing when the theme switches the indicators off", async () => {
    const pending = pendingLoader<any>();
    const Comp = lazyLoadComp("Text", "x", pending.loader);
    const { container } = render(<ThemeContext.Provider value={HIDING_INDICATORS}>{newComp(Comp).getView()}</ThemeContext.Provider>);
    expect(container.innerHTML).toBe("");
  });

  it("shows nothing without a theme", async () => {
    const pending = pendingLoader<any>();
    const Comp = lazyLoadComp("Text", "x", pending.loader);
    const { container } = render(newComp(Comp).getView());
    expect(container.innerHTML).toBe("");
  });

  it("shows the given loading element instead of the skeleton", async () => {
    const pending = pendingLoader<any>();
    const Comp = lazyLoadComp("Text", "x", pending.loader, () => <span>custom loading</span>);
    render(<ThemeContext.Provider value={SHOWING_INDICATORS}>{newComp(Comp).getView()}</ThemeContext.Provider>);
    expect(screen.getByText("custom loading")).toBeTruthy();
    expect(document.querySelector(".ant-skeleton")).toBeNull();
  });

  it("starts loading once when the view mounts", async () => {
    const loader = jest.fn().mockResolvedValue(null);
    const Comp = lazyLoadComp("Text", "x", loader);
    jest.spyOn(log, "error").mockImplementation(() => undefined);
    render(newComp(Comp).getView());
    await waitFor(() => expect(loader).toHaveBeenCalledTimes(1));
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("lazy loaded comp: when the load fails", () => {
  it("shows the error of a rejected load", async () => {
    const Comp = lazyLoadComp("Text", "x", () => Promise.reject(new Error("boom")));
    render(newComp(Comp).getView());
    expect(await screen.findByText("Error: boom")).toBeTruthy();
  });

  it("logs the missing comp and keeps showing the loading state when the loader gives none", async () => {
    const error = jest.spyOn(log, "error").mockImplementation(() => undefined);
    const loader = jest.fn().mockResolvedValue(null);
    const Comp = lazyLoadComp("Text", "some/path", loader);
    render(<ThemeContext.Provider value={SHOWING_INDICATORS}>{newComp(Comp).getView()}</ThemeContext.Provider>);
    await waitFor(() => expect(error).toHaveBeenCalledWith("loader not found, lazy load info:", "some/path"));
    expect(document.querySelector(".ant-skeleton")).toBeTruthy();
  });

  it("loads nothing without a comp path", async () => {
    const loader = jest.fn().mockResolvedValue(TextComp);
    const Comp = lazyLoadComp("Text", undefined, loader);
    render(newComp(Comp).getView());
    await act(async () => {
      await Promise.resolve();
    });
    expect(loader).not.toHaveBeenCalled();
  });
});

describe("lazy loaded comp: once loaded", () => {
  it("is replaced by the real comp, which keeps the value it was created with", async () => {
    const Comp = lazyLoadComp("Text", "x", async () => TextComp);
    const rendered = await renderCompView(Comp, { text: "LOADED-TEXT" });
    await waitFor(() => expect(screen.getByText("LOADED-TEXT")).toBeTruthy());
    expect(rendered.comp().toJsonValue()).toMatchObject({ text: "LOADED-TEXT" });
  });

  it("reads its value back before it is loaded as the value it was given", () => {
    const Comp = lazyLoadComp("Text", "x", async () => TextComp);
    expect(newComp(Comp, { text: "kept" }).toJsonValue()).toEqual({ text: "kept" });
  });

  it("wraps the loaded comp in a loading indicator, unless it says it has none", async () => {
    const wrapped = lazyLoadComp("Text", "x", async () => TextComp, undefined, false);
    await renderCompView(wrapped, { text: "WRAPPED-TEXT" });
    await waitFor(() => expect(screen.getByText("WRAPPED-TEXT").closest(".ant-spin-nested-loading")).toBeTruthy());
  });

  it("does not wrap the loaded comp in a loading indicator when it says it has none", async () => {
    const unwrapped = lazyLoadComp("Text", "x", async () => TextComp, undefined, true);
    await renderCompView(unwrapped, { text: "PLAIN-TEXT" });
    await waitFor(() => expect(screen.getByText("PLAIN-TEXT")).toBeTruthy());
    expect(screen.getByText("PLAIN-TEXT").closest(".ant-spin-nested-loading")).toBeNull();
  });

  it("the property view is a placeholder until it is loaded, and the height is not automatic", () => {
    const Comp = lazyLoadComp("Text", "x", async () => TextComp);
    const comp = newComp(Comp);
    const { container } = render(<>{comp.getPropertyView()}</>);
    expect(container.querySelector(".ant-skeleton")).toBeTruthy();
    expect(comp.autoHeight()).toBe(false);
  });
});
