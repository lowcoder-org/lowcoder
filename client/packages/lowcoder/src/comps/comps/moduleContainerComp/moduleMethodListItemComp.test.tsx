import { mountComp } from "test/compHarness.test.helpers";
import { ModuleMethodListItemComp } from "./moduleMethodListItemComp";

const METHOD = { name: "method1", action: {}, params: [] };

describe("ModuleMethodListItemComp", () => {
  it("runs the handler of an empty action without failing", async () => {
    const mounted = await mountComp(ModuleMethodListItemComp as any, METHOD as any);

    expect(() => (mounted.comp() as any).realExecute()).not.toThrow();
  });

  it("finishes an execute call without an action, as the module's method runner does", async () => {
    const mounted = await mountComp(ModuleMethodListItemComp as any, METHOD as any);

    await expect((mounted.comp() as any).execute([])).resolves.toBeUndefined();
  });
});
