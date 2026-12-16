import { uiCompRegistry } from "comps/uiCompRegistry";
import { registerRestorer } from "test/teardown.test.helpers";
import { loadComps } from "comps";

describe("loadComps of the application", () => {
  function emptyRegistry() {
    const before = { ...uiCompRegistry };
    registerRestorer(() => {
      Object.keys(uiCompRegistry).forEach((key) => delete uiCompRegistry[key]);
      Object.assign(uiCompRegistry, before);
    });
    Object.keys(uiCompRegistry).forEach((key) => delete uiCompRegistry[key]);
  }

  it("registers the built-in comps with a manifest each", () => {
    emptyRegistry();

    loadComps();

    const types = Object.keys(uiCompRegistry);
    expect(types.length).toBeGreaterThan(50);
    expect(types).toEqual(expect.arrayContaining(["button", "text", "table", "container", "module", "chart", "pieChart"]));
    types.forEach((type) => {
      const manifest = uiCompRegistry[type];
      expect({ type, hasName: Boolean(manifest.name), hasEnglishName: Boolean(manifest.enName), hasComp: Boolean(manifest.comp) }).toEqual({
        type,
        hasName: true,
        hasEnglishName: true,
        hasComp: true,
      });
    });
  });

  it("builds the search keywords of each comp in lower case without spaces", () => {
    emptyRegistry();

    loadComps();

    expect(uiCompRegistry.button.keywords).toBe(uiCompRegistry.button.keywords.toLowerCase());
    expect(uiCompRegistry.button.keywords).not.toMatch(/\s/);
    expect(uiCompRegistry.button.keywords).toContain(uiCompRegistry.button.enName.toLowerCase().replace(/\s+/g, ""));
  });

  it("registering twice leaves one manifest per type", () => {
    emptyRegistry();
    loadComps();
    const count = Object.keys(uiCompRegistry).length;

    loadComps();

    expect(Object.keys(uiCompRegistry)).toHaveLength(count);
  });
});
