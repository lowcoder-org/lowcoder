import { act, screen } from "@testing-library/react";
import { lazy } from "react";
import { renderPage } from "test/pageHarness.test.helpers";
import LazyRoute from "./LazyRoute";

const LOADED_TEXT = "lazy page loaded";

function pendingPage() {
  let resolve!: () => void;
  const gate = new Promise<void>((done) => (resolve = done));
  const Page = lazy(async () => {
    await gate;
    return { default: () => <div>{LOADED_TEXT}</div> };
  });
  return { Page, resolve };
}

describe("[LazyRoute]", () => {
  it.each([
    ["normal", { skeleton: 1, sider: 0, layout: 0 }],
    ["layout", { skeleton: 0, sider: 0, layout: 1 }],
    ["outAppLayout", { skeleton: 4, sider: 1, layout: 1 }],
  ] as const)("shows the %s fallback until the lazy component has loaded", async (fallback, expected) => {
    const { Page, resolve } = pendingPage();
    const { container } = renderPage(<LazyRoute path="/" component={Page} fallback={fallback} />);
    expect(screen.queryByText(LOADED_TEXT)).not.toBeInTheDocument();
    expect(container.querySelectorAll(".ant-skeleton")).toHaveLength(expected.skeleton);
    expect(container.querySelectorAll(".ant-layout-sider")).toHaveLength(expected.sider);
    expect(container.querySelectorAll(".ant-layout")).toHaveLength(expected.layout ? 2 : 0);

    await act(async () => resolve());
    expect(await screen.findByText(LOADED_TEXT)).toBeInTheDocument();
    expect(container.querySelector(".ant-skeleton")).not.toBeInTheDocument();
  });

  it("defaults to the normal fallback", () => {
    const { Page } = pendingPage();
    const { container } = renderPage(<LazyRoute path="/" component={Page} />);
    expect(container.querySelectorAll(".ant-skeleton")).toHaveLength(1);
    expect(container.querySelector(".ant-layout")).not.toBeInTheDocument();
  });

  it("does not render the route when the path does not match", () => {
    const { Page } = pendingPage();
    const { container } = renderPage(<LazyRoute path="/elsewhere" component={Page} />);
    expect(container.querySelector(".ant-skeleton")).not.toBeInTheDocument();
  });
});
