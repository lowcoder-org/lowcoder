import { act, render, screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { TourComp } from "comps/comps/tourComp/tourComp";
import { mountAppRoot, mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { executeMethodAction, renderCompViewInEditor } from "test/displayComps/displayComps.test.helpers";
import { JSONObject } from "util/jsonTypes";

const BUTTON_NAME = "button1";
const stepsOf = (...steps: JSONObject[]) => ({ manual: { manual: steps } });
const TOUR_POPUP = ".ant-tour";

// The tour reads the editor's component map to find the target of a step. The test comp registry has no `tour` entry, so
// the tour is rendered on its own (through the real instance hook) inside the editor state of an app that holds a button.
const APP_WITH_BUTTON = {
  ui: {
    items: { b1: { compType: "button", name: BUTTON_NAME, comp: { text: "Target" } } },
    layout: { b1: { i: "b1", x: 0, y: 0, w: 6, h: 5 } },
  },
  hooks: [],
};
const renderTour = (tour: JSONObject) => renderCompViewInEditor(TourComp, tour, APP_WITH_BUTTON);

describe("TourComp view", () => {
  it("renders nothing while closed", async () => {
    await renderTour({ options: stepsOf({ title: "T", description: "D" }) });
    expect(document.querySelector(TOUR_POPUP)).toBeNull();
  });

  it("shows the first step with its title and description rendered as HTML", async () => {
    await renderTour({
      open: { defaultValue: "true" },
      options: stepsOf({ title: "<b>Welcome</b> aboard", description: "<i>first</i> description" }),
    });

    const popup = await waitFor(() => {
      const found = document.querySelector(TOUR_POPUP) as HTMLElement;
      if (!found) throw new Error("tour not open yet");
      return found;
    });
    expect(popup.querySelector("b")).toHaveTextContent("Welcome");
    expect(popup.querySelector("i")).toHaveTextContent("first");
    expect(popup).toHaveTextContent("aboard");
  });

  it("opens through the open state and closes with the close button, writing open back to false", async () => {
    const user = setupUser();
    const { rendered } = await renderTour({ options: stepsOf({ title: "Hello", description: "World" }) });

    act(() => {
      rendered.comp().children.open.getView().onChange(true);
    });
    expect(await screen.findByText("Hello")).toBeInTheDocument();

    await user.click(document.querySelector(".ant-tour-close") as HTMLElement);
    await rendered.settle();

    await waitFor(() => expect(document.querySelector(TOUR_POPUP)).toBeNull());
    expect(rendered.comp().children.open.getView().value).toBe(false);
  });

  it("opens when the startTour method is executed", async () => {
    const { rendered } = await renderTour({ options: stepsOf({ title: "Begin", description: "d" }) });
    expect(document.querySelector(TOUR_POPUP)).toBeNull();

    rendered.dispatch(executeMethodAction("startTour"));

    expect(await screen.findByText("Begin")).toBeInTheDocument();
    expect(rendered.comp().children.open.getView().value).toBe(true);
  });

  it("steps to the next step with the next button", async () => {
    const user = setupUser();
    await renderTour({
      open: { defaultValue: "true" },
      options: stepsOf({ title: "One", description: "d1" }, { title: "Two", description: "d2" }),
    });
    expect(await screen.findByText("One")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /next/i }));

    expect(await screen.findByText("Two")).toBeInTheDocument();
  });

  it("draws no arrow for a step whose target does not exist (it is centred)", async () => {
    await renderTour({
      open: { defaultValue: "true" },
      placement: "",
      options: stepsOf({ title: "Nowhere", description: "d", target: "ghost" }),
    });
    await screen.findByText("Nowhere");
    expect(document.querySelector(".ant-tour-arrow")).toBeNull();
  });

  it("anchors a step to a rendered component by its name", async () => {
    const app = await mountAppRoot(APP_WITH_BUTTON);
    // the button's view fills its ref, which the tour step uses as the target
    render(app.wrap(() => app.root().children.ui.getAllCompItems()["b1"].getView()));
    await renderCompView(
      TourComp,
      { open: { defaultValue: "true" }, placement: "right", options: stepsOf({ title: "On button", description: "d", target: BUTTON_NAME }) },
      { editor: { state: app.editorState(), store: app.store } }
    );

    await screen.findByText("On button");
    expect(document.querySelector(".ant-tour-arrow")).not.toBeNull();
  });

  it("shows the cover image of a step", async () => {
    await renderTour({
      open: { defaultValue: "true" },
      options: stepsOf({ title: "Pic", description: "d", cover: "https://img.example/cover.png" }),
    });
    await screen.findByText("Pic");
    expect(document.querySelector(".ant-tour-cover img")).toHaveAttribute("src", "https://img.example/cover.png");
  });

  it("styles the tour as primary for the primary type", async () => {
    await renderTour({ open: { defaultValue: "true" }, type: "primary", options: stepsOf({ title: "P", description: "d" }) });
    await screen.findByText("P");
    expect(document.querySelector(".ant-tour-primary")).not.toBeNull();
  });
});

describe("TourComp step settings", () => {
  it("lets a step choose its own type over the type of the tour", async () => {
    await renderTour({
      open: { defaultValue: "true" },
      type: "default",
      options: stepsOf({ title: "Own type", description: "d", type: "primary" }),
    });
    await screen.findByText("Own type");
    expect(document.querySelector(".ant-tour-primary")).not.toBeNull();
  });

  it("keeps the type of the tour for a step whose type is empty", async () => {
    await renderTour({
      open: { defaultValue: "true" },
      type: "primary",
      options: stepsOf({ title: "Tour type", description: "d", type: "" }),
    });
    await screen.findByText("Tour type");
    expect(document.querySelector(".ant-tour-primary")).not.toBeNull();
  });

  it("places an anchored step on the side its placement names", async () => {
    const app = await mountAppRoot(APP_WITH_BUTTON);
    render(app.wrap(() => app.root().children.ui.getAllCompItems()["b1"].getView()));
    await renderCompView(
      TourComp,
      { open: { defaultValue: "true" }, options: stepsOf({ title: "Placed", description: "d", target: BUTTON_NAME, placement: "top" }) },
      { editor: { state: app.editorState(), store: app.store } }
    );

    await screen.findByText("Placed");
    expect(document.querySelector(".ant-tour")!.className).toContain("placement-top");
  });
});

describe("TourComp model and property view", () => {
  it("is not open by default and has its startTour method", async () => {
    const mounted = await mountComp(TourComp, {});
    expect(mounted.comp().children.open.getView().value).toBe(false);
    expect(mounted.comp().getMethodConfig().map((method: { name: string }) => method.name)).toContain("startTour");
  });

  it("lists the step editor and the customisation settings", async () => {
    await renderPropertyView(TourComp, {});
    expect(screen.getAllByText(trans("tour.section1Title")).length).toBeGreaterThan(0);
    expect(screen.getByText("customization")).toBeInTheDocument();
    expect(screen.getByText(trans("tour.disabledInteraction.label"))).toBeInTheDocument();
    expect(screen.getByText(trans("tour.placement.label"))).toBeInTheDocument();
  });
});
