import { screen } from "@testing-library/react";
import { MultiCompBuilder, valueComp } from "comps/generators";
import { evalAndReduce } from "comps/utils";
import { trans } from "i18n";
import { renderControl } from "test/controls/controls.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { StringControl } from "./codeControl";
import { manualTourStepsControl, tourStepsControl } from "./tourStepControl";

const POINT_ICON = "icon-three-point.svg";
const ROW_VIEW_TEXT = "row editor";

// a minimal step: a title, and a numeric id the control can number
const Step = new MultiCompBuilder({ title: StringControl, id: valueComp<number>(0) }, (props) => props)
  .setPropertyViewFn(() => <div>{ROW_VIEW_TEXT}</div>)
  .build();

const step = (title: string, id: number) => ({ title, id });
const editorState = { nameAndExposingInfo: () => ({}) };
const ids = (comp: any) => comp.children.manual.getView().map((m: any) => m.getView().id);

describe("manualTourStepsControl", () => {
  it("with a unique field, a later step repeating the field of an earlier one is not in the view", () => {
    const Control = manualTourStepsControl(Step, { uniqField: "title" });
    const comp = evalAndReduce(new Control({ value: { manual: [step("a", 0), step("a", 1), step("b", 2)] } } as any));
    expect(comp.getView().map((s: any) => [s.title, s.id])).toEqual([
      ["a", 0],
      ["b", 2],
    ]);
  });

  it("without a unique field every step is in the view, repeated or not", () => {
    const Control = manualTourStepsControl(Step, {});
    const comp = evalAndReduce(new Control({ value: { manual: [step("a", 0), step("a", 1)] } } as any));
    expect(comp.getView()).toHaveLength(2);
  });

  it("an empty list stays empty with a unique field", () => {
    const Control = manualTourStepsControl(Step, { uniqField: "title" });
    expect(evalAndReduce(new Control({ value: { manual: [] } } as any)).getView()).toEqual([]);
  });

  it("starts with the initial options when it has no value", () => {
    const Control = manualTourStepsControl(Step, { initOptions: [step("first", 0), step("second", 1)] });
    expect(evalAndReduce(new Control({} as any)).getView().map((s: any) => s.title)).toEqual(["first", "second"]);
  });

  it("exposes the steps keyed by position", () => {
    const Control = manualTourStepsControl(Step, {});
    const comp = evalAndReduce(new Control({ value: { manual: [step("a", 0), step("b", 1)] } } as any));
    expect(comp.exposingNode().evaluate()).toEqual([step("a", 0), step("b", 1)]);
  });

  it("without an auto-increment field a new step gets no id of its own", async () => {
    const user = setupUser();
    const Control = manualTourStepsControl(Step, { initOptions: [step("a", 5)] });
    const host = renderControl(Control, undefined, (comp) => comp.propertyView({}), { editorState });
    await user.click(screen.getByRole("button", { name: /Add/ }));
    expect(ids(host.comp())).toEqual([5, 0]);
  });

  describe("with an auto-increment field", () => {
    const Control = manualTourStepsControl(Step, { initOptions: [step("a", 0), step("b", 1)], autoIncField: "id" });

    it("a new step takes the smallest id nobody uses", async () => {
      const user = setupUser();
      const host = renderControl(Control, undefined, (comp) => comp.propertyView({}), { editorState });
      await user.click(screen.getByRole("button", { name: /Add/ }));
      expect(ids(host.comp())).toEqual([0, 1, 2]);
    });

    it("fills the gap a deleted step left", async () => {
      const user = setupUser();
      const host = renderControl(Control, undefined, (comp) => comp.propertyView({}), { editorState });
      await user.click(screen.getAllByText(POINT_ICON)[0]);
      await user.click(await screen.findByText("Delete"));
      expect(ids(host.comp())).toEqual([1]);
      await user.click(screen.getByRole("button", { name: /Add/ }));
      expect(ids(host.comp())).toEqual([1, 0]);
    });

    it("a copy gets a fresh id and keeps the rest of the step", async () => {
      const user = setupUser();
      const host = renderControl(Control, undefined, (comp) => comp.propertyView({}), { editorState });
      await user.click(screen.getAllByText(POINT_ICON)[1]);
      await user.click(await screen.findByText("Duplicate"));
      expect(host.comp().children.manual.getView().map((m: any) => [m.getView().title, m.getView().id])).toEqual([
        ["a", 0],
        ["b", 1],
        ["b", 2],
      ]);
    });
  });

  it("the list title is the one given, else the tour's default", () => {
    const Control = manualTourStepsControl(Step, { initOptions: [step("a", 0)] });
    const given = renderControl(Control, undefined, (comp) => comp.propertyView({ title: "Given" }), { editorState });
    expect(screen.getByText("Given")).toBeInTheDocument();
    given.view.unmount();
    renderControl(Control, undefined, (comp) => comp.propertyView({}), { editorState });
    expect(screen.getByText(trans("tour.section1Subtitle"))).toBeInTheDocument();
  });

  it("a row's editor is the step's own property view", async () => {
    const user = setupUser();
    renderControl(Control(), undefined, (comp) => comp.propertyView({}), { editorState });
    await user.click(screen.getByText("a"));
    expect(await screen.findByText(ROW_VIEW_TEXT)).toBeInTheDocument();

    function Control() {
      return manualTourStepsControl(Step, { initOptions: [step("a", 0)] });
    }
  });
});

describe("tourStepsControl", () => {
  const Control = tourStepsControl(Step, { initOptions: [step("one", 0)] });

  it("views the steps of its manual list", () => {
    const comp = evalAndReduce(new Control({} as any));
    expect(comp.getView().map((s: any) => s.title)).toEqual(["one"]);
  });

  it("exposes the steps of its manual list", () => {
    const comp = evalAndReduce(new Control({} as any));
    expect(comp.exposingNode().evaluate()).toEqual([step("one", 0)]);
  });

  it("draws the list of its manual control", () => {
    renderControl(Control, undefined, (comp) => comp.propertyView({ title: "Tour" }), { editorState });
    expect(screen.getByText("Tour")).toBeInTheDocument();
    expect(screen.getByText("one")).toBeInTheDocument();
  });
});
