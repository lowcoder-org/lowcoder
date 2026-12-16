import { render, screen } from "@testing-library/react";
import { trans } from "i18n";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import ErrorBoundary from "./errorBoundary";

const FAILURE = "boom";
const RETRY_LABEL = trans("jsonSchemaForm.retry");

/** A child that throws while `state.broken` is set. */
function Fragile({ state }: { state: { broken: boolean } }) {
  if (state.broken) {
    throw new Error(FAILURE);
  }
  return <p>healthy child</p>;
}

beforeEach(() => {
  // React logs a render error before the boundary catches it
  jest.spyOn(console, "error").mockImplementation(() => {});
  registerRestorer(() => (console.error as jest.Mock).mockRestore());
});

describe("ErrorBoundary", () => {
  it("renders its children while they do not throw", () => {
    render(
      <ErrorBoundary>
        <Fragile state={{ broken: false }} />
      </ErrorBoundary>
    );
    expect(screen.getByText("healthy child")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: RETRY_LABEL })).toBeNull();
  });

  it("shows the error and a retry button instead of a child that throws", () => {
    render(
      <ErrorBoundary>
        <Fragile state={{ broken: true }} />
      </ErrorBoundary>
    );
    expect(screen.getByText(`Error: ${FAILURE}`)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: RETRY_LABEL })).toBeInTheDocument();
    expect(screen.queryByText("healthy child")).toBeNull();
  });

  it("renders the children again after retry once they no longer throw", async () => {
    const user = setupUser();
    const state = { broken: true };
    render(
      <ErrorBoundary>
        <Fragile state={state} />
      </ErrorBoundary>
    );
    state.broken = false;
    await user.click(screen.getByRole("button", { name: RETRY_LABEL }));
    expect(screen.getByText("healthy child")).toBeInTheDocument();
    expect(screen.queryByText(`Error: ${FAILURE}`)).toBeNull();
  });

  it("shows the error again when retry meets the same failure", async () => {
    const user = setupUser();
    render(
      <ErrorBoundary>
        <Fragile state={{ broken: true }} />
      </ErrorBoundary>
    );
    await user.click(screen.getByRole("button", { name: RETRY_LABEL }));
    expect(screen.getByText(`Error: ${FAILURE}`)).toBeInTheDocument();
  });
});
