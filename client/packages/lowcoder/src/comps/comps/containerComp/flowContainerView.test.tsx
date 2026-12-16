import { fireEvent, render, screen } from "@testing-library/react";
import { EditorContext } from "comps/editorState";
import { createEditorStore, EditorStoreProvider } from "comps/editorStore";
import { mountAppRoot, EMPTY_APP_DSL } from "test/compHarness.test.helpers";
import { declaredStyle } from "./containerFixtures.test.helpers";
import { FlowContainerView } from "./flowContainerView";

// COV-DEAD-018: nothing in the app imports this view (grep of `flowContainerView` / `FlowContainerView` finds only this
// file and the type-only import of the flow container); it is tested directly so that its behaviour is pinned anyway.

const item = (name: string, text: string, hidden = false) => ({
  name,
  compType: "text" as const,
  view: <span>{text}</span>,
  autoHeight: false,
  hidden,
});

async function renderFlow(props: { layout: { i: string }[]; items: Record<string, ReturnType<typeof item>>; selectable?: boolean }) {
  const app = await mountAppRoot(EMPTY_APP_DSL);
  const view = render(
    app.wrap(
      <FlowContainerView
        layout={props.layout as any}
        items={props.items as any}
        dispatch={jest.fn()}
        minHeight="123px"
        selectable={props.selectable ?? true}
        maxWidth={456}
      />
    )
  );
  return { app, view };
}

describe("flow container view", () => {
  it("renders the comps in the order of the layout, skipping layout entries without a comp", async () => {
    await renderFlow({
      layout: [{ i: "b" }, { i: "missing" }, { i: "a" }],
      items: { a: item("first", "FIRST"), b: item("second", "SECOND") },
    });
    const texts = Array.from(document.querySelectorAll("span")).map((span) => span.textContent);
    expect(texts).toEqual(["SECOND", "FIRST"]);
  });

  it("is sized by the min height and the max width it is given", async () => {
    await renderFlow({ layout: [{ i: "a" }], items: { a: item("first", "FIRST") } });
    expect(declaredStyle(screen.getByText("FIRST"), "min-height")).toBe("123px");
    expect(declaredStyle(screen.getByText("FIRST"), "max-width")).toBe("456px");
  });

  it("does not select a comp when the view is not selectable", async () => {
    const { app } = await renderFlow({ layout: [{ i: "a" }], items: { a: item("first", "FIRST") }, selectable: false });
    fireEvent.mouseOver(screen.getByText("FIRST"));
    fireEvent.click(screen.getByText("FIRST"));
    expect(Array.from(app.store.getState().selectedCompNames)).toEqual([]);
  });

  it("clicking a comp selects it in the editor", async () => {
    const { app } = await renderFlow({ layout: [{ i: "a" }], items: { a: item("first", "FIRST") } });
    fireEvent.mouseOver(screen.getByText("FIRST"));
    fireEvent.click(screen.getByText("FIRST"));
    expect(Array.from(app.store.getState().selectedCompNames)).toEqual(["first"]);
  });
});
