import { mountComp } from "test/compHarness.test.helpers";
import OutputListComp from "comps/comps/moduleContainerComp/ioComp/outputListComp";
import { trans } from "i18n";

const OUTPUTS = [
  { name: "total", description: "the total", value: "{{a.value}}" },
  { name: "count", description: "", value: "1" },
];

describe("OutputListComp name validation", () => {
  it("accepts an unchanged name", async () => {
    const { comp } = await mountComp(OutputListComp, OUTPUTS);

    expect(comp().handleValidateName("total", "total")).toBe("");
  });

  it("accepts a new valid name", async () => {
    const { comp } = await mountComp(OutputListComp, OUTPUTS);

    expect(comp().handleValidateName("total", "sum")).toBe("");
  });

  it("rejects a name the editor does not allow, with the reason the rename check gives", async () => {
    const { comp } = await mountComp(OutputListComp, OUTPUTS);

    const error = comp().handleValidateName("total", "not valid!");

    expect(error).not.toBe("");
    expect(error).toBe(trans("comp.nameRegex"));
  });

  it("rejects the name of another output", async () => {
    const { comp } = await mountComp(OutputListComp, OUTPUTS);

    expect(comp().handleValidateName("total", "count")).toBe(trans("module.nameExists", { name: "count" }));
  });
});

describe("OutputListComp editing", () => {
  it("lists the names of its outputs", async () => {
    const { comp } = await mountComp(OutputListComp, OUTPUTS);

    expect(comp().names()).toEqual(["total", "count"]);
  });

  it("adds an output with an unused generated name and an empty value", async () => {
    const { comp } = await mountComp(OutputListComp, [{ name: "output1", description: "", value: "" }]);

    comp().handleAdd();

    expect(comp().names()).toEqual(["output1", "output2"]);
    expect(comp().getView()[1].children.value.unevaledValue).toBe("");
  });

  it("deletes an output by its index", async () => {
    const { comp } = await mountComp(OutputListComp, OUTPUTS);

    comp().handleDelete(0);

    expect(comp().names()).toEqual(["count"]);
  });
});
