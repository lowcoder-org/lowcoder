import { screen, waitFor } from "@testing-library/react";
import { renderEditorPanel } from "test/modulesNav/modulesNav.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { trans } from "i18n";
import { QueryLibraryContext, QueryLibraryState } from "util/context/QueryLibraryContext";
import { QueryLibraryComp } from "./queryLibraryComp";

const QUERY = { compType: "js", comp: { script: "return 1" }, id: "lib-q1", name: "query1", triggerType: "manual" };
const input = (name: string, description = "") => ({ name, description, value: "1" });

/** The input list panel of a query library comp, inside the context the editor view gives it. */
async function renderInputs(inputs: ReturnType<typeof input>[]) {
  const rendered = await renderEditorPanel(QueryLibraryComp, { query: QUERY, inputs } as any, (comp: any) => (
    <QueryLibraryContext.Provider value={new QueryLibraryState(comp, jest.fn())}>
      {comp.children.inputs.getPropertyView()}
    </QueryLibraryContext.Provider>
  ));
  const names = () => (rendered.mounted.comp() as any).children.inputs.getView().map((item: any) => item.children.name.getView());
  return { ...rendered, names, user: setupUser() };
}

/** The three-point icons that open the menu of each input. */
const menuIcons = () => Array.from(document.querySelectorAll("svg[tabindex='-1']"));

describe("InputListComp without inputs", () => {
  it("tells that there are no inputs and offers to add one", async () => {
    await renderInputs([]);

    expect(screen.getByText(trans("queryLibrary.emptyInputs"))).toBeInTheDocument();
    expect(screen.getByText(trans("queryLibrary.clickToAdd"))).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("adds an input with a generated name and switches to the list when the add link is clicked", async () => {
    const { user, names } = await renderInputs([]);

    await user.click(screen.getByText(trans("queryLibrary.clickToAdd")));

    expect(names()).toEqual(["queryInput1"]);
    expect(await screen.findByText("queryInput1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: trans("addItem") })).toBeInTheDocument();
    expect(screen.queryByText(trans("queryLibrary.emptyInputs"))).toBeNull();
  });
});

describe("InputListComp with inputs", () => {
  it("lists every input by its name", async () => {
    await renderInputs([input("first"), input("second")]);

    expect(screen.getByText("first")).toBeInTheDocument();
    expect(screen.getByText("second")).toBeInTheDocument();
    expect(screen.queryByText(trans("queryLibrary.emptyInputs"))).toBeNull();
  });

  it("adds an input whose name does not clash with an existing one, and opens its name editor", async () => {
    const { user, names } = await renderInputs([input("queryInput1")]);

    await user.click(screen.getByRole("button", { name: trans("addItem") }));

    expect(names()).toEqual(["queryInput1", "queryInput2"]);
    expect(await screen.findByText(trans("queryLibrary.inputName"))).toBeInTheDocument();
    expect(screen.getByText(trans("queryLibrary.inputDesc"))).toBeInTheDocument();
  });

  it("does not open a name editor for the inputs that already existed", async () => {
    await renderInputs([input("first"), input("second")]);

    expect(screen.queryByText(trans("queryLibrary.inputName"))).toBeNull();
  });

  it("opens the name editor from the edit item of the input menu", async () => {
    const { user } = await renderInputs([input("first")]);

    await user.click(menuIcons()[0]);
    await user.click(await screen.findByText(trans("edit")));

    expect(await screen.findByText(trans("queryLibrary.inputName"))).toBeInTheDocument();
  });

  it("deletes the input chosen in its menu and keeps the others", async () => {
    const { user, names } = await renderInputs([input("first"), input("second")]);
    await user.click(menuIcons()[1]);
    await user.click(await screen.findByText(trans("delete")));

    expect(names()).toEqual(["first"]);
  });

  it("shows the description of an input as its tooltip label", async () => {
    const { user } = await renderInputs([input("first", "what it means")]);

    await user.hover(screen.getByText("first"));

    expect(await screen.findByText("what it means")).toBeInTheDocument();
  });

  describe("in the editor of an input", () => {
    async function openEditor() {
      const rendered = await renderInputs([input("first"), input("second")]);
      await rendered.user.click(menuIcons()[0]);
      await rendered.user.click(await screen.findByText(trans("edit")));
      await screen.findByText(trans("queryLibrary.inputName"));
      return rendered;
    }
    /** The text box in the row of the editor that is labelled `label`. */
    const boxOf = (label: string) =>
      screen.getByText(label).closest(".tooltipLabel")!.parentElement!.parentElement!.querySelector("input") as HTMLInputElement;
    const nameBox = () => boxOf(trans("queryLibrary.inputName"));

    /** Types a name and waits for the editor to have validated it (the text box reports changes after a pause), then presses Enter. */
    async function enterName(user: ReturnType<typeof setupUser>, typed: string) {
      const validate = jest.spyOn(QueryLibraryState.prototype, "checkRename");
      registerRestorer(() => validate.mockRestore());
      await user.clear(nameBox());
      await user.type(nameBox(), typed);
      await waitFor(() => expect(validate).toHaveBeenLastCalledWith("first", typed));
      await user.keyboard("{Enter}");
    }

    it("renames the input when a free name is entered", async () => {
      const { user, names } = await openEditor();

      await enterName(user, "renamed");

      await waitFor(() => expect(names()).toEqual(["renamed", "second"]));
    });

    it("refuses the name of another input, shows why, and keeps the old name", async () => {
      const { user, names } = await openEditor();

      await enterName(user, "second");

      expect(await screen.findByText(trans("query.nameExists", { name: "second" }))).toBeInTheDocument();
      expect(names()).toEqual(["first", "second"]);
    });

    it("stores the description the user types", async () => {
      const { user, mounted } = await openEditor();
      await user.type(boxOf(trans("queryLibrary.inputDesc")), "meaning");

      await waitFor(() => expect((mounted.comp() as any).children.inputs.getView()[0].children.description.getView()).toBe("meaning"));
    });
  });
});
