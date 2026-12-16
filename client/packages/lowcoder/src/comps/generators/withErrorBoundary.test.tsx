import { fireEvent, render, screen } from "@testing-library/react";
import { trans } from "i18n";
import { registerRestorer } from "test/teardown.test.helpers";
import { simpleMultiComp } from "./multi";
import { valueComp, withViewFn } from "./simpleGenerators";
import { withErrorBoundary } from "./withErrorBoundary";

const ERROR_MESSAGE = "view exploded";

/** React logs each caught render error; the logs are expected here and are only silenced, not asserted. */
function silenceReactErrorLogs() {
  const spy = jest.spyOn(console, "error").mockImplementation(() => {});
  registerRestorer(() => spy.mockRestore());
  return spy;
}

describe("withErrorBoundary", () => {
  it("renders the view of a comp that works", () => {
    const Comp = withErrorBoundary(withViewFn(simpleMultiComp({ n: valueComp<number>(1) }), () => <span>fine</span>));
    render(new Comp({ value: {} }).getView());
    expect(screen.getByText("fine")).toBeInTheDocument();
    expect(screen.queryByText(trans("errorBoundary.encounterError"), { exact: false })).not.toBeInTheDocument();
  });

  it("shows the message when the view fails while it renders, and renders again after a reload click", () => {
    silenceReactErrorLogs();
    const state = { failing: true };
    const Comp = withErrorBoundary(
      withViewFn(simpleMultiComp({ n: valueComp<number>(1) }), () => {
        if (state.failing) {
          throw new Error(ERROR_MESSAGE);
        }
        return <span>recovered</span>;
      })
    );
    render(new Comp({ value: {} }).getView());

    expect(screen.getByText(trans("errorBoundary.encounterError"), { exact: false })).toBeInTheDocument();
    expect(screen.getByText(ERROR_MESSAGE, { exact: false })).toBeInTheDocument();
    expect(screen.queryByText("recovered")).not.toBeInTheDocument();

    state.failing = false;
    fireEvent.click(screen.getByText(trans("errorBoundary.clickToReload")));

    expect(screen.getByText("recovered")).toBeInTheDocument();
    expect(screen.queryByText(ERROR_MESSAGE, { exact: false })).not.toBeInTheDocument();
  });

  it("shows the message when building the view itself throws, and builds it again after a reload click", () => {
    const state = { failing: true };
    class BrokenComp extends (valueComp<number>(0) as new (params: any) => any) {
      getView() {
        if (state.failing) {
          throw new Error(ERROR_MESSAGE);
        }
        return <span>rebuilt</span>;
      }
    }
    const Comp = withErrorBoundary(BrokenComp as any) as typeof BrokenComp;
    render(new Comp({ value: 0 }).getView());

    expect(screen.getByText(ERROR_MESSAGE, { exact: false })).toBeInTheDocument();

    state.failing = false;
    fireEvent.click(screen.getByText(trans("errorBoundary.clickToReload")));

    expect(screen.getByText("rebuilt")).toBeInTheDocument();
  });

  it("keeps the failure inside the boundary and renders its siblings", () => {
    silenceReactErrorLogs();
    const Comp = withErrorBoundary(
      withViewFn(simpleMultiComp({}), () => {
        throw new Error(ERROR_MESSAGE);
      })
    );
    render(
      <>
        <span>sibling</span>
        {new Comp({ value: {} }).getView()}
      </>
    );
    expect(screen.getByText("sibling")).toBeInTheDocument();
    expect(screen.getByText(ERROR_MESSAGE, { exact: false })).toBeInTheDocument();
  });
});
