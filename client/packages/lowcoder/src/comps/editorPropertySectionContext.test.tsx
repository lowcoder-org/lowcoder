import { act, render, screen } from "@testing-library/react";
import { useContext } from "react";
import { PropertySectionContext } from "lowcoder-design";
import { EditorStoreProvider, createEditorStore } from "comps/editorStore";
import type { EditorState } from "./editorState";
import { EditorPropertySectionProvider } from "./editorPropertySectionContext";

const FIRST_COMP = "button1";
const SECOND_COMP = "text1";
const SECTION = "Basic";

/** Only `selectedComps` of the editor state matters to the provider: it names the comp whose sections are shown. */
function editorStateWith(names: string[]) {
  return {
    selectedComps: (selected: Set<string>) =>
      Object.fromEntries(names.filter((name) => selected.has(name)).map((name) => [`key-${name}`, {}])),
  } as unknown as EditorState;
}

function Consumer() {
  const { compName, state, toggle } = useContext(PropertySectionContext);
  return (
    <>
      <span>comp:{compName || "none"}</span>
      <span>state:{JSON.stringify(state)}</span>
      <button onClick={() => toggle(compName, SECTION)}>toggle</button>
      <button onClick={() => toggle("other", SECTION)}>toggle other</button>
    </>
  );
}

function setup(names: string[] = [FIRST_COMP, SECOND_COMP]) {
  const store = createEditorStore();
  const view = render(
    <EditorStoreProvider store={store}>
      <EditorPropertySectionProvider editorState={editorStateWith(names)}>
        <Consumer />
      </EditorPropertySectionProvider>
    </EditorStoreProvider>
  );
  return { store, view };
}

describe("EditorPropertySectionProvider", () => {
  it("has no comp name while nothing is selected", () => {
    setup();
    expect(screen.getByText("comp:none")).toBeInTheDocument();
  });

  it("names the selected comp by its key and follows the selection", () => {
    const { store } = setup();

    act(() => store.getState().setSelectedCompNames(new Set([FIRST_COMP])));
    expect(screen.getByText(`comp:key-${FIRST_COMP}`)).toBeInTheDocument();

    act(() => store.getState().setSelectedCompNames(new Set([SECOND_COMP])));
    expect(screen.getByText(`comp:key-${SECOND_COMP}`)).toBeInTheDocument();
  });

  it("toggling a section closes it, toggling again opens it, per comp", () => {
    const { store } = setup();
    act(() => store.getState().setSelectedCompNames(new Set([FIRST_COMP])));
    expect(screen.getByText("state:{}")).toBeInTheDocument();

    act(() => screen.getByText("toggle").click());
    expect(screen.getByText(`state:${JSON.stringify({ [`key-${FIRST_COMP}`]: { [SECTION]: false } })}`)).toBeInTheDocument();

    act(() => screen.getByText("toggle").click());
    expect(screen.getByText(`state:${JSON.stringify({ [`key-${FIRST_COMP}`]: { [SECTION]: true } })}`)).toBeInTheDocument();
  });

  it("keeps the state of another comp when one is toggled", () => {
    const { store } = setup();
    act(() => store.getState().setSelectedCompNames(new Set([FIRST_COMP])));
    act(() => screen.getByText("toggle").click());

    act(() => screen.getByText("toggle other").click());

    expect(
      screen.getByText(`state:${JSON.stringify({ [`key-${FIRST_COMP}`]: { [SECTION]: false }, other: { [SECTION]: false } })}`)
    ).toBeInTheDocument();
  });
});
