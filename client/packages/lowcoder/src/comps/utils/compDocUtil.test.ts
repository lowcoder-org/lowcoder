// loaded first, as the application does: the comp modules import each other in a cycle
import "comps/queries/queryComp";
import { trans } from "i18n";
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

describe("component documentation links of special components", () => {
  test.each([
    { compType: "chat", key: "docUrls.githubAiChat" },
    { compType: "chatBox", key: "docUrls.githubChatBox" },
    { compType: "chatController", key: "docUrls.githubChatController" },
  ])("$compType has its own page on GitHub", ({ compType, key }) => {
    const url = getComponentDocUrl(compType as any);
    expect(url).toBe(trans(key));
    expect(url).toMatch(/^https:\/\/github\.com\/lowcoder-org\/lowcoder\/.+\.md$/);
    // not the generic components page
    expect(url).not.toContain("app.lowcoder.cloud/components");
  });

  test("an empty component type has neither link", () => {
    expect(getComponentDocUrl("" as any)).toBe("");
    expect(getComponentPlaygroundUrl("" as any)).toBe("");
  });
});
