import { act, render, screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { evalAndReduce } from "comps/utils";
import { editorText, findCodeEditors, renderControl, replaceEditorText } from "test/controls/controls.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { IconControl, IconPicker } from "./iconControl";

const STAR = "/icon:solid/star";
const USER = "/icon:solid/user";
const IMAGE_URL = "https://example.test/pic.png";
const LABEL = "Icon";

const svgByText = (text: string | RegExp) =>
  Array.from(document.querySelectorAll("svg")).find((svg) => (typeof text === "string" ? svg.textContent === text : text.test(svg.textContent ?? "")));
const jsSwitch = () => svgByText(/icon-Js/i)!;

function modelOf(value: string) {
  return evalAndReduce(new IconControl({ value }));
}

// the first code editor of a worker loads lazily; under a coverage run with every suite in parallel such a test needs more than the default 5 s
const COLD_EDITOR_TEST_TIMEOUT_MS = 20000;

describe("IconControl model", () => {
  it("saves an icon reference or an empty value in select mode, and the code text in code mode", () => {
    expect(modelOf("").toJsonValue()).toBe("");
    expect(modelOf(STAR).toJsonValue()).toBe(STAR);
    expect(modelOf(IMAGE_URL).toJsonValue()).toBe(IMAGE_URL);
    expect(modelOf(`{{ "${STAR}" }}`).toJsonValue()).toBe(`{{ "${STAR}" }}`);
  });

  it("wraps the icon reference into code when switching to code mode, and unwraps it when switching back", () => {
    const select = modelOf(STAR);
    const code = evalAndReduce(select.reduce(select.changeModeAction()));
    expect(code.toJsonValue()).toBe(`{{ "${STAR}" }}`);
    const back = evalAndReduce(code.reduce(code.changeModeAction()));
    expect(back.toJsonValue()).toBe(STAR);
  });

  it("keeps an empty value empty across a mode switch", () => {
    const empty = modelOf("");
    const code = evalAndReduce(empty.reduce(empty.changeModeAction()));
    expect(code.toJsonValue()).toBe("");
  });

  it("goes to code mode when a value that is not an icon reference is stored, and does not leave it by itself", async () => {
    const host = renderControl(IconControl, STAR, (comp) => comp.propertyView({ label: LABEL }));
    await screen.findByTitle("Star");

    host.dispatch(host.comp().changeValueAction(IMAGE_URL));
    expect(host.comp().toJsonValue()).toBe(IMAGE_URL);
    expect((await findCodeEditors(1)).map(editorText)).toEqual([IMAGE_URL]);

    host.dispatch(host.comp().changeValueAction(USER));
    expect(host.comp().toJsonValue()).toBe(USER);
    // still in code mode: the switch is lit and the editor is still there
    expect(svgByText("icon-Js-colors.svg")).toBeDefined();
    expect((await findCodeEditors(1)).map(editorText)).toEqual([USER]);
  }, COLD_EDITOR_TEST_TIMEOUT_MS);

  it("leaves the instance alone for an action that is not its own", () => {
    const comp = modelOf(STAR);
    expect(comp.reduce({ type: "unrelated" } as any)).toBe(comp);
  });

  it("dispatches through the dispatch it is moved to", () => {
    const first = jest.fn();
    const second = jest.fn();
    const moved = new IconControl({ value: "", dispatch: first }).changeDispatch(second);
    moved.dispatchChangeValueAction(STAR);
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it("exposes its evaluated text, and has no generic property view", () => {
    const comp = modelOf(`{{ "a" + "b" }}`);
    expect(comp.exposingNode()).toBeDefined();
    expect(comp.nodeWithoutCache()).toBeDefined();
    expect(() => comp.getPropertyView()).toThrow("Method not implemented.");
  });
});

describe("IconPicker", () => {
  it("shows the chosen icon with its title, and an invitation while there is none", async () => {
    const { rerender } = render(<IconPicker value="" onChange={jest.fn()} label={LABEL} />);
    expect(screen.getByText(trans("iconControl.selectIcon"))).toBeInTheDocument();

    rerender(<IconPicker value={STAR} onChange={jest.fn()} label={LABEL} />);
    expect(await screen.findByTitle("Star")).toBeInTheDocument();
    expect(screen.queryByText(trans("iconControl.selectIcon"))).toBeNull();
  });

  it("clears the icon with the clear button without opening the list", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    render(<IconPicker value={STAR} onChange={onChange} label={LABEL} />);
    await screen.findByTitle("Star");

    await user.click(svgByText("icon-deleteinput.svg")!);

    expect(onChange).toHaveBeenCalledWith("");
    expect(screen.queryByPlaceholderText(/search/i)).toBeNull();
  });
});

describe("IconControl property view", () => {
  it("lets the user search the list and pick an icon", async () => {
    const user = setupUser();
    const host = renderControl(IconControl, "", (comp) => comp.propertyView({ label: LABEL }));

    await user.click(screen.getByRole("button"));
    const search = await screen.findByPlaceholderText(/search/i);
    await user.type(search, "star");
    const popup = search.closest("div[role='tooltip']") as HTMLElement;
    await user.click(await within(popup).findByText("solid/star"));

    expect(host.comp().toJsonValue()).toBe(STAR);
    expect(await screen.findByTitle("Star")).toBeInTheDocument();
  });

  it("clears the picked icon from the button", async () => {
    const user = setupUser();
    const host = renderControl(IconControl, STAR, (comp) => comp.propertyView({ label: LABEL }));
    await screen.findByTitle("Star");

    await user.click(svgByText("icon-deleteinput.svg")!);

    expect(host.comp().toJsonValue()).toBe("");
    expect(screen.getByText(trans("iconControl.selectIcon"))).toBeInTheDocument();
  });

  it("switches to the code editor with the icon wrapped in code, and back to the picker", async () => {
    const user = setupUser();
    const host = renderControl(IconControl, STAR, (comp) => comp.propertyView({ label: LABEL }));
    await screen.findByTitle("Star");

    await user.click(jsSwitch());
    const [editor] = await findCodeEditors(1);
    expect(editorText(editor)).toBe(`{{ "${STAR}" }}`);
    expect(host.comp().toJsonValue()).toBe(`{{ "${STAR}" }}`);

    await user.click(jsSwitch());
    expect(await screen.findByTitle("Star")).toBeInTheDocument();
    expect(host.comp().toJsonValue()).toBe(STAR);
  });

  it("stores what is typed into the code editor", async () => {
    const host = renderControl(IconControl, `{{ "${STAR}" }}`, (comp) => comp.propertyView({ label: LABEL }));
    const [editor] = await findCodeEditors(1);

    replaceEditorText(editor, `{{ "${USER}" }}`);

    await waitFor(() => expect(host.comp().toJsonValue()).toBe(`{{ "${USER}" }}`), { timeout: 3000 });
  });

  it("inserts an icon picked from the list into the code at the cursor", async () => {
    const user = setupUser();
    const host = renderControl(IconControl, `{{ 1 }}`, (comp) => comp.propertyView({ label: LABEL }));
    const [editor] = await findCodeEditors(1);
    await user.click(editor.querySelector(".cm-content")!);

    await user.click(await screen.findByText(trans("iconControl.insertIcon")));
    const search = await screen.findByPlaceholderText(/search/i);
    await user.type(search, "user");
    const popup = search.closest("div[role='tooltip']") as HTMLElement;
    await user.click(await within(popup).findByText("solid/user"));

    await waitFor(() => expect(editorText(editor)).toContain(`"${USER}"`));
    await waitFor(() => expect(host.comp().toJsonValue()).toContain(`"${USER}"`), { timeout: 3000 });
  }, COLD_EDITOR_TEST_TIMEOUT_MS);

  it("draws an icon in the card of the code editor, in place of the icon text", async () => {
    renderControl(IconControl, `{{ "${STAR}" }}`, (comp) => comp.propertyView({ label: LABEL }));
    const [editor] = await findCodeEditors(1);
    // the editor draws the icon reference as an icon widget
    await waitFor(() => expect(editor.querySelector("svg[data-icon='star']")).not.toBeNull());
  });
});

describe("IconControl code editor: the icon drawn in the text", () => {
  it("clicking the icon opens the list at its place, and the icon picked replaces it", async () => {
    const user = setupUser();
    const host = renderControl(IconControl, `{{ "${STAR}" }}`, (comp) => comp.propertyView({ label: LABEL }));
    const [editor] = await findCodeEditors(1);
    const widget = await waitFor(() => {
      const found = editor.querySelector<HTMLElement>(".cm-icon-widget-cls");
      expect(found).not.toBeNull();
      return found!;
    });

    await user.click(widget);
    const search = await screen.findByPlaceholderText(/search/i);
    await user.type(search, "user");
    const popup = search.closest("div[role='tooltip']") as HTMLElement;
    await user.click(await within(popup).findByText("solid/user"));

    await waitFor(() => expect(editorText(editor)).toBe(`{{ "${USER}" }}`));
    await waitFor(() => expect(host.comp().toJsonValue()).toBe(`{{ "${USER}" }}`), { timeout: 3000 });
  }, COLD_EDITOR_TEST_TIMEOUT_MS);

  it("clicking text that is not an icon opens nothing", async () => {
    const user = setupUser();
    renderControl(IconControl, `{{ "${STAR}" + 1 }}`, (comp) => comp.propertyView({ label: LABEL }));
    const [editor] = await findCodeEditors(1);
    await user.click(editor.querySelector(".cm-content")!);
    expect(screen.queryByPlaceholderText(/search/i)).not.toBeInTheDocument();
  });
});

describe("IconControl model: no-op changes", () => {
  it("setting the same icon again changes nothing, and a code value keeps the editor mode", () => {
    const select = modelOf(STAR);
    expect(evalAndReduce(select.reduce(select.changeValueAction(STAR))).toJsonValue()).toBe(STAR);
    const code = modelOf(`{{ "${STAR}" }}`);
    const next = evalAndReduce(code.reduce(code.changeValueAction(`{{ "${USER}" }}`)));
    expect(next.toJsonValue()).toBe(`{{ "${USER}" }}`);
  });
});

describe("IconControl view", () => {
  it("draws an image for an address and nothing for an empty value", () => {
    const { container, rerender } = render(<>{modelOf(IMAGE_URL).getView()}</>);
    expect(container.querySelector("img")?.getAttribute("src")).toBe(IMAGE_URL);
    rerender(<>{modelOf("").getView()}</>);
    expect(container.querySelector("img")).toBeNull();
  });
});
