import * as barrel from "./index";
import { actionCategories, actionRegistry, getAllActionItems } from "./actionConfigs";
import { ActionInputSection } from "./actionInputSection";
import { CSSComp, GlobalCSSComp, LibsComp, ScriptComp } from "./components";
import { PreloadComp } from "./preLoadComp";
import { PreloadConfigModal } from "./preloadConfigModal";
import { AddJSLibraryButton, CustomDropdown, JSLibraryWrapper } from "./styled";
import { CSSTabPane, JavaScriptTabPane } from "./tabPanes";
import { TabKey } from "./types";
import { generateComponentActionItems, getComponentCategories, runScript } from "./utils";

describe("the preLoadComp barrel", () => {
  it("re-exports the very things of the modules that hold them", () => {
    expect(barrel.PreloadComp).toBe(PreloadComp);
    expect([barrel.LibsComp, barrel.ScriptComp, barrel.CSSComp, barrel.GlobalCSSComp]).toEqual([LibsComp, ScriptComp, CSSComp, GlobalCSSComp]);
    expect(barrel.PreloadConfigModal).toBe(PreloadConfigModal);
    expect(barrel.ActionInputSection).toBe(ActionInputSection);
    expect([barrel.JavaScriptTabPane, barrel.CSSTabPane]).toEqual([JavaScriptTabPane, CSSTabPane]);
    expect([barrel.actionRegistry, barrel.getAllActionItems, barrel.actionCategories]).toEqual([actionRegistry, getAllActionItems, actionCategories]);
    expect([barrel.CustomDropdown, barrel.AddJSLibraryButton, barrel.JSLibraryWrapper]).toEqual([CustomDropdown, AddJSLibraryButton, JSLibraryWrapper]);
    expect([barrel.runScript, barrel.generateComponentActionItems, barrel.getComponentCategories]).toEqual([
      runScript,
      generateComponentActionItems,
      getComponentCategories,
    ]);
  });

  it("exports the tab keys with the values the tabs are stored under", () => {
    expect(barrel.TabKey).toBe(TabKey);
    expect(TabKey).toEqual({ JavaScript: "js", CSS: "css", GLOBAL_CSS: "global_css" });
  });
});
