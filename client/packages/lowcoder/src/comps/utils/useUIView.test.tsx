import { render, screen } from "@testing-library/react";
import { lazy } from "react";
import { EditorContext, EditorState } from "comps/editorState";
import { useUIView } from "./useUIView";

const MOBILE_MAX_WIDTH = 500;

function editorWithWidth(maxWidth: number | undefined) {
  return { getAppSettings: () => ({ maxWidth }) } as unknown as EditorState;
}

function View({ mobile, pc }: { mobile: React.ReactNode; pc: React.ReactNode }) {
  return useUIView(mobile, pc);
}

function renderWith(editor: EditorState | undefined, mobile: React.ReactNode, pc: React.ReactNode) {
  return render(
    <EditorContext.Provider value={editor as EditorState}>
      <View mobile={mobile} pc={pc} />
    </EditorContext.Provider>
  );
}

describe("useUIView", () => {
  it("shows the pc view for an app wider than the mobile limit", () => {
    renderWith(editorWithWidth(MOBILE_MAX_WIDTH + 1), <span>mobile</span>, <span>pc</span>);
    expect(screen.getByText("pc")).toBeInTheDocument();
    expect(screen.queryByText("mobile")).not.toBeInTheDocument();
  });

  it("shows the mobile view for an app at the mobile limit", () => {
    renderWith(editorWithWidth(MOBILE_MAX_WIDTH), <span>mobile</span>, <span>pc</span>);
    expect(screen.getByText("mobile")).toBeInTheDocument();
    expect(screen.queryByText("pc")).not.toBeInTheDocument();
  });

  it("shows the pc view when the app has no width setting or no editor is around", () => {
    renderWith(editorWithWidth(undefined), <span>mobile</span>, <span>pc</span>);
    expect(screen.getByText("pc")).toBeInTheDocument();
  });

  it("shows the pc view without any editor state", () => {
    renderWith(undefined, <span>mobile</span>, <span>pc</span>);
    expect(screen.getByText("pc")).toBeInTheDocument();
  });

  it("a lazy mobile view shows a skeleton while it loads, then the view", async () => {
    let finishLoading: (module: { default: () => JSX.Element }) => void = () => {};
    const LazyMobile = lazy(() => new Promise<{ default: () => JSX.Element }>((resolve) => (finishLoading = resolve)));
    const { container } = renderWith(editorWithWidth(MOBILE_MAX_WIDTH), <LazyMobile />, <span>pc</span>);

    expect(container.querySelector(".ant-skeleton")).not.toBeNull();
    expect(screen.queryByText("loaded mobile view")).not.toBeInTheDocument();

    finishLoading({ default: () => <span>loaded mobile view</span> });

    expect(await screen.findByText("loaded mobile view")).toBeInTheDocument();
    expect(container.querySelector(".ant-skeleton")).toBeNull();
  });
});
