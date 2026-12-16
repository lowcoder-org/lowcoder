import "@testing-library/jest-dom";
import { act, render, screen, waitFor } from "@testing-library/react";
import { renderPage } from "test/pageHarness.test.helpers";
import { resetEditorLayoutStore } from "test/editorShell/editorShell.test.helpers";
import { stubAxios } from "test/httpBoundary.test.helpers";
import { useEditorLayoutStore } from "pages/editor/editorLayoutStore";
import EditorSkeletonView, { EditorLoadingSpin } from "pages/editor/editorSkeletonView";

const COLD_TEST_TIMEOUT_MS = 20000;
const EDIT_ROUTE = "/apps/app-1/edit";
const VIEW_ROUTE = "/apps/app-1/view";
const APP_PATH = "/apps/:applicationId/:viewMode";
const BOTTOM_HEIGHT_PX = 333;

function mountSkeleton(route: string = EDIT_ROUTE) {
  resetEditorLayoutStore();
  stubAxios({});
  return renderPage(<EditorSkeletonView />, { route, path: APP_PATH });
}

describe("EditorSkeletonView", () => {
  it("in the editor draws the frame of the editor: canvas spinner and the lazily loaded panels", async () => {
    const { container } = mountSkeleton();
    // the middle and left panels are lazily loaded chunks
    await waitFor(() => expect(container.querySelector(".ant-spin")).toBeInTheDocument(), { timeout: 5000 });
    // the left panel is a lazily loaded chunk holding the skeleton paragraph
    await waitFor(() => expect(container.querySelector(".ant-skeleton")).toBeInTheDocument(), { timeout: 5000 });
    // the right panel of the real editor (its insert tab) loads lazily
    expect(await screen.findByPlaceholderText(/search/i, undefined, { timeout: 5000 })).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("leaves out the panels that the layout has closed", async () => {
    resetEditorLayoutStore();
    stubAxios({});
    act(() => {
      useEditorLayoutStore.setState({ panelStatus: { left: false, bottom: false, right: false } });
    });
    const { container } = renderPage(<EditorSkeletonView />, { route: EDIT_ROUTE, path: APP_PATH });
    await waitFor(() => expect(container.querySelector(".ant-spin")).toBeInTheDocument(), { timeout: 5000 });
    expect(container.querySelector(".ant-skeleton")).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/search/i)).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("gives the bottom placeholder the saved height of the bottom panel", async () => {
    resetEditorLayoutStore();
    stubAxios({});
    act(() => {
      useEditorLayoutStore.setState({
        panelStatus: { left: false, bottom: true, right: false },
        panelStyle: { ...useEditorLayoutStore.getState().panelStyle, bottom: { h: BOTTOM_HEIGHT_PX } },
      });
    });
    const { container } = renderPage(<EditorSkeletonView />, { route: EDIT_ROUTE, path: APP_PATH });
    await waitFor(() => expect(container.querySelector(`div[style*="height: ${BOTTOM_HEIGHT_PX}px"]`)).toBeInTheDocument());
  }, COLD_TEST_TIMEOUT_MS);

  it("for a user who only views the app shows the product loading page instead of the editor frame", async () => {
    const { container } = mountSkeleton(VIEW_ROUTE);
    expect(container.querySelector(".ant-layout")).toBeInTheDocument();
    expect(container.querySelector(".ant-spin")).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);
});

describe("EditorLoadingSpin", () => {
  it("fills the given height", () => {
    const { container } = render(<EditorLoadingSpin height={120} />);
    expect((container.firstElementChild as HTMLElement).style.height).toBe("120px");
  });

  it("fills the window height by default", () => {
    const { container } = render(<EditorLoadingSpin />);
    expect((container.firstElementChild as HTMLElement).style.height).toBe("100vh");
  });
});
