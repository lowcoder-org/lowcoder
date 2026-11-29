// loaded first, as the application does: the comp modules import each other in a cycle
import "comps/queries/queryComp";
import { getComponentDocUrl, getComponentPlaygroundUrl } from "./compDocUtil";

/** The documentation and playground links of a component's menu; an empty link hides its entry. */
describe("component menu links", () => {
  test("a module has documentation and no playground", () => {
    expect(getComponentDocUrl("module")).toBe("https://docs.lowcoder.cloud/lowcoder-documentation/build-applications/create-a-new-app/modules");
    expect(getComponentPlaygroundUrl("module")).toBe("");
  });

  test("another component has both", () => {
    const playground = getComponentPlaygroundUrl("button");

    console.log("[compDocUtil] button", getComponentDocUrl("button"), playground);
    expect(playground).toBe("https://app.lowcoder.cloud/playground/button/1");
    expect(getComponentDocUrl("button")).toBe("https://app.lowcoder.cloud/components/button");
  });
});
