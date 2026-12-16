import { act, render, screen } from "@testing-library/react";
import { registerRestorer } from "test/teardown.test.helpers";
import { createEditorStore, EditorStoreProvider, EditorStoreSelector, useEditorStore } from ".";

function SelectedNames() {
  const names = useEditorStore((state) => state.selectedCompNames);
  return <span>selected:{Array.from(names).join(",") || "none"}</span>;
}

describe("useEditorStore", () => {
  it("reads the state of the store of the provider and follows its changes", () => {
    const store = createEditorStore();
    render(
      <EditorStoreProvider store={store}>
        <SelectedNames />
      </EditorStoreProvider>
    );
    expect(screen.getByText("selected:none")).toBeInTheDocument();

    act(() => store.getState().setSelectedCompNames(new Set(["button1", "text1"])));

    expect(screen.getByText("selected:button1,text1")).toBeInTheDocument();
  });

  it("two providers give two independent views", () => {
    const first = createEditorStore();
    const second = createEditorStore();
    render(
      <>
        <EditorStoreProvider store={first}>
          <SelectedNames />
        </EditorStoreProvider>
        <EditorStoreProvider store={second}>
          <SelectedNames />
        </EditorStoreProvider>
      </>
    );

    act(() => first.getState().setSelectedCompNames(new Set(["button1"])));

    expect(screen.getAllByText(/^selected:/).map((node) => node.textContent)).toEqual(["selected:button1", "selected:none"]);
  });

  it("throws a clear error outside a provider", () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    registerRestorer(() => spy.mockRestore());
    expect(() => render(<SelectedNames />)).toThrow("useEditorStore must be used inside EditorStoreProvider");
  });
});

describe("EditorStoreSelector", () => {
  it("passes the selected value to its render function and renders again when it changes", () => {
    const store = createEditorStore();
    const seen: boolean[] = [];
    render(
      <EditorStoreProvider store={store}>
        <EditorStoreSelector selector={(state) => state.isDragging}>
          {(dragging) => {
            seen.push(dragging);
            return <span>dragging:{String(dragging)}</span>;
          }}
        </EditorStoreSelector>
      </EditorStoreProvider>
    );
    expect(screen.getByText("dragging:false")).toBeInTheDocument();

    act(() => store.getState().setDragging(true));

    expect(screen.getByText("dragging:true")).toBeInTheDocument();
    expect(seen).toEqual([false, true]);
  });

  it("does not render again for a change of something it did not select", () => {
    const store = createEditorStore();
    const children = jest.fn((dragging: boolean) => <span>dragging:{String(dragging)}</span>);
    render(
      <EditorStoreProvider store={store}>
        <EditorStoreSelector selector={(state) => state.isDragging}>{children}</EditorStoreSelector>
      </EditorStoreProvider>
    );
    const rendersBefore = children.mock.calls.length;

    act(() => store.getState().setForceShowGrid(true));

    expect(children.mock.calls.length).toBe(rendersBefore);
  });
});
