import { render, screen } from "@testing-library/react";
import { fromRecord, fromValue } from "lowcoder-core";
import { StringControl } from "comps/controls/codeControl";
import { evalAndReduce } from "comps/utils";
import { CompContext } from "comps/utils/compContext";
import { Theme, ThemeContext } from "comps/utils/themeContext";
import { simpleMultiComp } from "./multi";
import { withViewFn } from "./simpleGenerators";
import { withIsLoading, withIsLoadingMethod } from "./withIsLoading";

const ViewComp = withViewFn(simpleMultiComp({ text: StringControl }), (comp) => <span>{comp.children.text.getView()}</span>);
const LoadingComp = withIsLoading(ViewComp);

const dataNode = fromValue("aaa");
const fetching = (isFetching: boolean) => ({
  query1: fromRecord({ data: dataNode, isFetching: fromValue(isFetching) }),
});

function loadingComp(isFetching: boolean) {
  return evalAndReduce(new LoadingComp({ value: { text: "{{query1.data}}" } }), fetching(isFetching));
}

type Indicator = { theme?: { showDataLoadingIndicators?: boolean; dataLoadingIndicator?: string }; compIndicator?: boolean };

function renderView(comp: { getView: () => any }, { theme, compIndicator }: Indicator = {}) {
  const themeValue = theme ? ({ theme } as unknown as Theme) : undefined;
  return render(
    <ThemeContext.Provider value={themeValue}>
      <CompContext.Provider value={{ compType: "text", comp: compIndicator === undefined ? undefined : { comp: { showDataLoadingIndicators: compIndicator } } }}>
        {comp.getView()}
      </CompContext.Provider>
    </ThemeContext.Provider>
  );
}

const spinning = (container: HTMLElement) => container.querySelector(".ant-spin-spinning") !== null;

describe("withIsLoading: the loading indicator of the view", () => {
  it("shows the view of the comp inside the wrapper, loading or not", () => {
    const { container } = renderView(loadingComp(false));
    expect(screen.getByText("aaa")).toBeInTheDocument();
    expect(spinning(container)).toBe(false);
  });

  it("does not spin when the comp is loading but neither the theme nor the comp asks for an indicator", () => {
    const { container } = renderView(loadingComp(true));
    expect(screen.getByText("aaa")).toBeInTheDocument();
    expect(spinning(container)).toBe(false);
  });

  it("spins while loading when the theme asks for indicators", () => {
    const { container } = renderView(loadingComp(true), { theme: { showDataLoadingIndicators: true } });
    expect(spinning(container)).toBe(true);
    expect(screen.getByText("aaa")).toBeInTheDocument();
  });

  it("stops spinning when the loading is over", () => {
    const { container } = renderView(loadingComp(false), { theme: { showDataLoadingIndicators: true } });
    expect(spinning(container)).toBe(false);
  });

  it("the setting of the comp wins over the theme: a comp can turn the indicator off", () => {
    const { container } = renderView(loadingComp(true), { theme: { showDataLoadingIndicators: true }, compIndicator: false });
    expect(spinning(container)).toBe(false);
  });

  it("the setting of the comp wins over the theme: a comp can turn the indicator on", () => {
    const { container } = renderView(loadingComp(true), { theme: { showDataLoadingIndicators: false }, compIndicator: true });
    expect(spinning(container)).toBe(true);
  });

  it("a comp that asks for an indicator while it is not loading shows none", () => {
    const { container } = renderView(loadingComp(false), { compIndicator: true });
    expect(spinning(container)).toBe(false);
  });

  it("shows a skeleton instead of the content while loading when the theme uses skeletons", () => {
    const { container } = renderView(loadingComp(true), { theme: { showDataLoadingIndicators: true, dataLoadingIndicator: "skeleton" } });
    expect(container.querySelector(".ant-skeleton")).not.toBeNull();
    expect(screen.queryByText("aaa")).not.toBeInTheDocument();
    expect(spinning(container)).toBe(false);
  });

  it("shows the content with the skeleton theme when the comp is not loading", () => {
    const { container } = renderView(loadingComp(false), { theme: { showDataLoadingIndicators: true, dataLoadingIndicator: "skeleton" } });
    expect(screen.getByText("aaa")).toBeInTheDocument();
    expect(container.querySelector(".ant-skeleton")).toBeNull();
  });

  it("follows the fetching state of the data it depends on", () => {
    let comp = loadingComp(false);
    expect((comp as any).isLoading).toBe(false);
    comp = evalAndReduce(comp, fetching(true));
    expect((comp as any).isLoading).toBe(true);
    comp = evalAndReduce(comp, fetching(false));
    expect((comp as any).isLoading).toBe(false);
  });
});

describe("withIsLoadingMethod", () => {
  const LoadingString = withIsLoadingMethod(StringControl);

  function stringComp(isFetching: boolean, data = "aaa") {
    const node = fromValue(data);
    return evalAndReduce(new LoadingString({ value: "{{query1.data}}" }), {
      query1: fromRecord({ data: node, isFetching: fromValue(isFetching) }),
    });
  }

  it("keeps the evaluated value and is not loading by default", () => {
    const comp = stringComp(false);
    expect(comp.getView()).toBe("aaa");
    expect(comp.isLoading()).toBe(false);
  });

  it("reports loading while the data it depends on is fetched, and the value stays available", () => {
    let comp = stringComp(true);
    expect(comp.isLoading()).toBe(true);
    expect(comp.getView()).toBe("aaa");

    comp = evalAndReduce(comp, {
      query1: fromRecord({ data: fromValue("bbb"), isFetching: fromValue(false) }),
    });

    expect(comp.isLoading()).toBe(false);
    expect(comp.getView()).toBe("bbb");
  });

  it("stays loading when it is evaluated again with the same fetching state", () => {
    const comp = stringComp(true);
    const again = evalAndReduce(comp, {
      query1: fromRecord({ data: fromValue("aaa"), isFetching: fromValue(true) }),
    });
    expect(again.isLoading()).toBe(true);
  });
});
