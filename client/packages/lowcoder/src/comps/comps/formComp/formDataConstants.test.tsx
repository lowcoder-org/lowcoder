import { render, screen } from "@testing-library/react";
import { CompNameContext } from "comps/editorState";
import { trans } from "i18n";
import { mountAppRoot } from "test/compHarness.test.helpers";
import { appDsl, gridItem, registerLayoutComps, simpleContainerData } from "comps/comps/containerComp/containerFixtures.test.helpers";
import { FormDataPropertyView, formDataChildren } from "./formDataConstants";

const INPUT_NAME = "nameInput";

/** The data key section for the comp of this name, rendered in the editor of an app whose form holds `nameInput`. */
async function renderSection(compName: string, parentType: "form" | "container") {
  registerLayoutComps();
  const dsl: any = appDsl([
    gridItem("p1", parentType, "parent1", {
      container: {
        showHeader: false,
        showFooter: false,
        body: { 0: { view: { layout: { i1: { i: "i1", x: 0, y: 0, w: 6, h: 5 } }, items: { i1: { compType: "input", name: INPUT_NAME, comp: {} } } } } },
      },
    }),
  ]);
  const app = await mountAppRoot(dsl);
  const children = { formDataKey: app.root().children.ui.getAllCompItems()["i1"].children.comp.children.formDataKey } as any;
  const Section = () => <>{FormDataPropertyView(children)}</>;
  return render(
    app.wrap(
      <CompNameContext.Provider value={compName}>
        <Section />
      </CompNameContext.Provider>
    )
  );
}

describe("the data key section of a comp's property view", () => {
  it("is shown for a comp inside a form, with the data key control", async () => {
    await renderSection(INPUT_NAME, "form");
    expect(screen.getByText(trans("form"))).toBeTruthy();
    expect(screen.getByText(trans("formComp.name"))).toBeTruthy();
  });

  it("is not shown for a comp inside another kind of container", async () => {
    const { container } = await renderSection(INPUT_NAME, "container");
    expect(container.textContent).toBe("");
  });

  it("is not shown for a comp the editor does not know", async () => {
    const { container } = await renderSection("unknownName", "form");
    expect(container.textContent).toBe("");
  });

  it("the children it adds to a comp are the data key", () => {
    expect(Object.keys(formDataChildren)).toEqual(["formDataKey"]);
  });
});
