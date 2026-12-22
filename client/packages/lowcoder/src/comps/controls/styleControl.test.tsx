import { render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { ReactNode, useEffect, useState } from "react";
import { trans } from "i18n";
import { evalAndReduce } from "comps/utils";
import { CompContext } from "comps/utils/compContext";
import { BackgroundColorContext } from "comps/utils/backgroundColorContext";
import { ThemeContext } from "comps/utils/themeContext";
import { EditorContext } from "comps/editorState";
import { createEditorStore, EditorStoreProvider } from "comps/editorStore";
import { defaultTheme } from "constants/themeConstants";
import { mountComp } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { styleControl, useStyle } from "./styleControl";
import { DEP_TYPE } from "./styleControlConstants";

const THEME_PRIMARY = "#AA0000";
const THEME_TEXT_DARK = "#101010";
const THEME_TEXT_LIGHT = "#F0F0F0";
const THEME_CANVAS = "#E0E0E0";
const THEME_SURFACE = "#FFFFFF";
const COMP_TYPE = "probeComp";
const STYLE_KEY = "style";
const OTHER_THEME_ID = "theme-new";

const BASE_THEME = {
  primary: THEME_PRIMARY,
  textDark: THEME_TEXT_DARK,
  textLight: THEME_TEXT_LIGHT,
  canvas: THEME_CANVAS,
  primarySurface: THEME_SURFACE,
  border: "#C0C0C0",
} as any;

type Ctx = {
  theme?: Record<string, unknown>;
  themeId?: string;
  compType?: string;
  comp?: Record<string, unknown>;
  bgColor?: string;
  /** fake editor state: only the two reads of the style hooks */
  maxWidth?: number;
  preventAppStylesOverwriting?: boolean;
};

function Providers({ ctx = {}, children }: { ctx?: Ctx; children: ReactNode }) {
  const editorState =
    ctx.maxWidth !== undefined || ctx.preventAppStylesOverwriting !== undefined
      ? ({
          nameAndExposingInfo: () => ({}),
          getAppSettings: () => ({ maxWidth: ctx.maxWidth }),
          getAppSettingsComp: () => ({ getView: () => ({ preventAppStylesOverwriting: ctx.preventAppStylesOverwriting }) }),
        } as any)
      : undefined;
  return (
    <EditorStoreProvider store={createEditorStore()}>
      <EditorContext.Provider value={editorState}>
        <ThemeContext.Provider value={ctx.theme ? ({ theme: ctx.theme, themeId: ctx.themeId } as any) : undefined}>
          <BackgroundColorContext.Provider value={ctx.bgColor}>
            <CompContext.Provider value={{ comp: ctx.comp ? { comp: ctx.comp } : undefined, compType: ctx.compType ?? "" } as any}>
              {children}
            </CompContext.Provider>
          </BackgroundColorContext.Provider>
        </ThemeContext.Provider>
      </EditorContext.Provider>
    </EditorStoreProvider>
  );
}

function viewOf(configs: readonly any[], value: Record<string, string>, ctx: Ctx = {}, styleKey: string = STYLE_KEY) {
  const Style = styleControl(configs, styleKey);
  const comp = evalAndReduce(new Style({ value } as any));
  const { result } = renderHook(() => comp.getView() as Record<string, string | undefined>, {
    wrapper: ({ children }) => <Providers ctx={ctx}>{children}</Providers>,
  });
  return result.current;
}

/** The kinds `calcColors` handles by the key it reads from the theme: `{ name: kind, <kind>: kind }`. */
const THEME_KEY_KINDS = [
  "lineHeight",
  "textSize",
  "radius",
  "borderWidth",
  "rotation",
  "backgroundImage",
  "backgroundImageRepeat",
  "backgroundImageSize",
  "backgroundImagePosition",
  "backgroundImageOrigin",
  "headerBackgroundImage",
  "headerBackgroundImageRepeat",
  "headerBackgroundImageSize",
  "headerBackgroundImagePosition",
  "headerBackgroundImageOrigin",
  "footerBackgroundImage",
  "footerBackgroundImageRepeat",
  "footerBackgroundImageSize",
  "footerBackgroundImagePosition",
  "footerBackgroundImageOrigin",
  "textWeight",
  "fontFamily",
  "fontStyle",
  "textTransform",
  "textDecoration",
  "borderStyle",
  "margin",
  "direction",
  "detailSize",
  "chartOpacity",
  "chartBoxShadow",
  "chartBorderStyle",
  "chartBorderRadius",
  "chartBorderWidth",
  "chartTextSize",
  "chartTextWeight",
  "chartFontFamily",
  "chartFontStyle",
  "padding",
  "boxShadow",
  "boxShadowColor",
  "chartBackgroundColor",
  "chartGradientColor",
  "chartShadowColor",
  "chartBorderColor",
  "chartTextColor",
  "animationIterationCount",
  "opacity",
  "animation",
  "animationDelay",
  "animationDuration",
] as const;

/** Kinds whose control is a colour code control: they accept colours only. */
const COLOR_VALUED_KINDS = new Set(["boxShadowColor", "chartBackgroundColor", "chartGradientColor", "chartShadowColor", "chartBorderColor", "chartTextColor"]);
const COLOR_VALUE = "#123456";
const kindConfig = (kind: string) => ({ name: kind, label: `label-${kind}`, [kind]: kind });
const userValueOf = (kind: string) => (COLOR_VALUED_KINDS.has(kind) ? COLOR_VALUE : `user-${kind}`);
const themeValueOf = (kind: string) => (COLOR_VALUED_KINDS.has(kind) ? "#654321" : `theme-${kind}`);

describe("style values (calcColors through the control view)", () => {
  it("keeps what the user typed for every kind of setting, whatever the theme says", () => {
    const configs = THEME_KEY_KINDS.map(kindConfig);
    const value = Object.fromEntries(THEME_KEY_KINDS.map((kind) => [kind, userValueOf(kind)]));
    const themed = Object.fromEntries(THEME_KEY_KINDS.map((kind) => [kind, "from-theme"]));

    const view = viewOf(configs, value, { theme: { ...BASE_THEME, ...themed } });

    expect(view).toEqual(value);
  });

  it("takes the theme's value for every kind of setting the user left empty", () => {
    const configs = THEME_KEY_KINDS.map(kindConfig);
    const themed = Object.fromEntries(THEME_KEY_KINDS.map((kind) => [kind, themeValueOf(kind)]));

    const view = viewOf(configs, {}, { theme: { ...BASE_THEME, ...themed } });

    expect(view).toEqual(themed);
  });

  it("resolves a user colour that names a theme colour to the theme's colour, and passes other colours through", () => {
    const configs = [
      { name: "background", label: "Background", color: "#ffffff" },
      { name: "accent", label: "Accent", color: "#000000" },
    ];
    expect(viewOf(configs, { background: "primary", accent: "#abcdef" }, { theme: BASE_THEME })).toEqual({
      background: THEME_PRIMARY,
      accent: "#ABCDEF",
    });
    expect(viewOf(configs, { background: "canvas" }, { theme: BASE_THEME }).background).toBe(THEME_CANVAS);
  });

  it("derives a dependent colour from the colour it depends on, using the user's value of that colour", () => {
    const configs = [
      { name: "background", label: "Background", color: "#ffffff" },
      { name: "border", label: "Border", depName: "background", transformer: (c: string) => `border-of(${c})` },
    ];
    expect(viewOf(configs, { background: "#112233" }, { theme: BASE_THEME })).toEqual({
      background: "#112233",
      border: "border-of(#112233)",
    });
  });

  it("derives a contrast text colour from its background with the theme's two text colours", () => {
    const { contrastText } = jest.requireActual("./styleControlConstants");
    const configs = [
      { name: "background", label: "Background", color: "#ffffff" },
      { name: "text", label: "Text", depName: "background", depType: DEP_TYPE.CONTRAST_TEXT, transformer: contrastText },
    ];
    expect(viewOf(configs, { background: "#000000" }, { theme: BASE_THEME }).text).toBe(THEME_TEXT_LIGHT);
    expect(viewOf(configs, { background: "#ffffff" }, { theme: BASE_THEME }).text).toBe(THEME_TEXT_DARK);
  });

  it("derives a theme-based colour from the theme key, and from the container's background for canvas-based ones", () => {
    const { contrastText } = jest.requireActual("./styleControlConstants");
    const configs = [
      { name: "label", label: "Label", depTheme: "primarySurface", depType: DEP_TYPE.CONTRAST_TEXT, transformer: contrastText },
      { name: "canvasText", label: "Canvas text", depTheme: "canvas", depType: DEP_TYPE.CONTRAST_TEXT, transformer: contrastText },
      { name: "accent", label: "Accent", depTheme: "primary", depType: DEP_TYPE.SELF, transformer: (c: string) => c },
      { name: "background", label: "Background", depTheme: "canvas", depType: DEP_TYPE.SELF, transformer: (c: string) => c },
    ];
    // no container background: the theme's canvas colour decides
    expect(viewOf(configs, {}, { theme: BASE_THEME })).toEqual({
      label: THEME_TEXT_DARK,
      canvasText: THEME_TEXT_DARK,
      accent: THEME_PRIMARY,
      background: THEME_CANVAS,
    });
    // a dark container background replaces the canvas colour for the two canvas-based entries only
    const onDark = viewOf(configs, {}, { theme: BASE_THEME, bgColor: "#000000" });
    expect(onDark.canvasText).toBe(THEME_TEXT_LIGHT);
    expect(onDark.background).toBe("#000000");
    expect(onDark.label).toBe(THEME_TEXT_DARK);
    expect(onDark.accent).toBe(THEME_PRIMARY);
  });

  it("combines the colour it depends on with the theme key when a setting names both", () => {
    const configs = [
      { name: "background", label: "Background", color: "#ffffff" },
      { name: "mix", label: "Mix", depName: "background", depTheme: "primary", transformer: (a: string, b: string) => `${a}+${b}` },
    ];
    expect(viewOf(configs, { background: "#445566" }, { theme: BASE_THEME }).mix).toBe(`#445566+${THEME_PRIMARY}`);
  });

  it("rejects nothing for an unknown kind: an empty value stays empty when the theme has no such key", () => {
    const view = viewOf([{ name: "stray", label: "Stray" } as any], {}, { theme: BASE_THEME });
    expect(view.stray).toBeUndefined();
  });

  it("useStyle gives the empty-value result of the theme in context", () => {
    const configs = [kindConfig("radius"), kindConfig("padding")];
    const { result } = renderHook(() => useStyle(configs), {
      wrapper: ({ children }) => (
        <ThemeContext.Provider value={{ theme: { ...BASE_THEME, radius: "6px", padding: "2px" } } as any}>
          <BackgroundColorContext.Provider value="#000000">{children}</BackgroundColorContext.Provider>
        </ThemeContext.Provider>
      ),
    });
    expect(result.current).toEqual({ radius: "6px", padding: "2px" });
  });

  it("useStyle without a theme returns an entry per setting, empty for settings the theme would fill", () => {
    const { result } = renderHook(() => useStyle([kindConfig("radius")]));
    expect(result.current.radius).toBeUndefined();
  });
});

describe("which theme and which values a component gets (useThemeStyles)", () => {
  const THEME = {
    ...BASE_THEME,
    radius: "5px",
    components: { [COMP_TYPE]: { [STYLE_KEY]: { radius: "11px", background: "#00FF00" } } },
  };
  const configs = [kindConfig("radius"), { name: "background", label: "Background", color: "#ffffff" }];

  it("uses the user's values and the theme for a comp that has no type", () => {
    expect(viewOf(configs, { radius: "2px" }, { theme: THEME, themeId: OTHER_THEME_ID })).toMatchObject({ radius: "2px" });
    expect(viewOf(configs, {}, { theme: THEME, themeId: OTHER_THEME_ID }).radius).toBe("5px");
  });

  it("keeps the user's values when the comp was styled with the current theme", () => {
    const view = viewOf(
      configs,
      { radius: "2px" },
      { theme: THEME, themeId: OTHER_THEME_ID, compType: COMP_TYPE, comp: { appliedThemeId: OTHER_THEME_ID } }
    );
    expect(view.radius).toBe("2px");
  });

  it("drops the user's values and takes the theme's per-component style when the applied theme is another one", () => {
    const view = viewOf(
      configs,
      { radius: "2px", background: "#112233" },
      { theme: THEME, themeId: OTHER_THEME_ID, compType: COMP_TYPE, comp: { appliedThemeId: "theme-old" } }
    );
    expect(view).toEqual({ radius: "11px", background: "#00FF00" });
  });

  it("keeps the user's values and the default theme when the comp prevents style overwriting", () => {
    const view = viewOf(
      configs,
      { radius: "2px", background: "#112233" },
      {
        theme: THEME,
        themeId: OTHER_THEME_ID,
        compType: COMP_TYPE,
        comp: { appliedThemeId: "theme-old", preventStyleOverwriting: true },
      }
    );
    expect(view.radius).toBe("2px");
    expect(view.background).toBe("#112233");
    const defaultRadius = viewOf(
      configs,
      {},
      { theme: THEME, themeId: OTHER_THEME_ID, compType: COMP_TYPE, comp: { appliedThemeId: "theme-old", preventStyleOverwriting: true } }
    ).radius;
    expect(defaultRadius).toBe(defaultTheme.radius);
  });

  it("keeps the user's values when the app setting prevents style overwriting", () => {
    const view = viewOf(
      configs,
      { radius: "2px" },
      {
        theme: THEME,
        themeId: OTHER_THEME_ID,
        compType: COMP_TYPE,
        comp: { appliedThemeId: "theme-old" },
        preventAppStylesOverwriting: true,
      }
    );
    expect(view.radius).toBe("2px");
  });

  it("applies the theme to every comp in the theme preview, whatever the comp says", () => {
    const view = viewOf(
      configs,
      { radius: "2px" },
      { theme: THEME, themeId: "preview-theme", compType: COMP_TYPE, comp: { appliedThemeId: "theme-old", preventStyleOverwriting: true } }
    );
    expect(view.radius).toBe("2px");
    const themed = viewOf(
      configs,
      {},
      { theme: THEME, themeId: "preview-theme", compType: COMP_TYPE, comp: { appliedThemeId: "theme-old" } }
    );
    expect(themed.radius).toBe("11px");
  });

  it("applies the default theme's component styles in the default theme", () => {
    const view = viewOf(
      [kindConfig("borderWidth")],
      {},
      { theme: BASE_THEME, themeId: "default-theme-id", compType: "link", comp: { appliedThemeId: "other" } },
      STYLE_KEY
    );
    expect(view.borderWidth).toBeDefined();
  });

  describe("the border width of input fields", () => {
    const inputConfigs = [kindConfig("borderWidth")];
    const THEME_WITH_BORDER = {
      ...BASE_THEME,
      borderWidth: "4px",
      components: { input: { style: { borderWidth: "2px" }, labelStyle: {} } },
    };

    it("takes the border width of the comp's own style entry in the theme, not the theme-wide one", () => {
      const view = viewOf(
        inputConfigs,
        {},
        { theme: THEME_WITH_BORDER, themeId: "t", compType: "input", comp: { appliedThemeId: "t" } },
        "style"
      );
      expect(view.borderWidth).toBe("2px");
    });

    it("is 0px for another style of an input comp whose theme entry has no border width", () => {
      const view = viewOf(
        inputConfigs,
        {},
        { theme: THEME_WITH_BORDER, themeId: "t", compType: "input", comp: { appliedThemeId: "t" } },
        "labelStyle"
      );
      expect(view.borderWidth).toBe("0px");
    });

    it("leaves the field-level style alone and does not apply to comps that are not input fields", () => {
      const fieldStyle = viewOf(
        inputConfigs,
        {},
        { theme: THEME_WITH_BORDER, themeId: "t", compType: "input", comp: { appliedThemeId: "t" } },
        "inputFieldStyle"
      );
      expect(fieldStyle.borderWidth).toBe("4px");
      const notInput = viewOf(
        inputConfigs,
        {},
        { theme: THEME_WITH_BORDER, themeId: "t", compType: "text", comp: { appliedThemeId: "t" } },
        "labelStyle"
      );
      expect(notInput.borderWidth).toBe("4px");
    });
  });
});

describe("defaults for settings the theme does not define", () => {
  const NO_THEME_KEYS = { ...BASE_THEME };

  // Fix-agnostic precondition: the theme's own value reaches the view for each of these kinds, so a failure below is
  // about the fallback and not about the lookup.
  it("returns the theme's value for the kinds that have a fallback", () => {
    const fallbackKinds = ["textWeight", "fontFamily", "fontStyle", "textTransform", "textDecoration", "borderStyle", "animation", "animationDelay"];
    const themed = Object.fromEntries(fallbackKinds.map((kind) => [kind, `theme-${kind}`]));
    expect(viewOf(fallbackKinds.map(kindConfig), {}, { theme: { ...NO_THEME_KEYS, ...themed } })).toEqual(themed);
  });

  // COV-DEF-251: the second pass of calcColors replaces the fallbacks and static colours by the (missing) theme value (plans/coverage-defects.md)
  const FALLBACKS: Array<[string, string]> = [
    ["lineHeight", "20px"],
    ["textSize", "14px"],
    ["textWeight", "normal"],
    ["fontFamily", "sans-serif"],
    ["fontStyle", "normal"],
    ["textTransform", "none"],
    ["textDecoration", "none"],
    ["borderStyle", "solid"],
    ["animation", "none"],
    ["animationDelay", "0s"],
    ["animationDuration", "0s"],
    ["animationIterationCount", "0"],
    ["boxShadow", "0px 0px 0px"],
    ["rotation", "0deg"],
    ["borderWidth", "0px"],
    ["backgroundImageRepeat", "no-repeat"],
    ["backgroundImageSize", "cover"],
    ["backgroundImagePosition", "center"],
    ["backgroundImageOrigin", "padding-box"],
    ["headerBackgroundImageRepeat", "no-repeat"],
    ["footerBackgroundImageOrigin", "padding-box"],
    ["direction", "0 0 1 1"],
    ["detailSize", "24px 12px"],
    ["chartOpacity", "1"],
    ["chartBoxShadow", "1px 1px 1px"],
    ["chartBorderStyle", "solid"],
    ["chartBorderRadius", "1px"],
    ["chartBorderWidth", "1px"],
    ["chartTextSize", "14px"],
    ["chartTextWeight", "normal"],
    ["chartFontFamily", "Arial"],
    ["chartFontStyle", "normal"],
  ];

  // the views are built once, outside the inverted tests: only the comparison with the expected value is inverted
  const STATIC_COLOUR = "#F5222D";
  const BACKGROUND_COLOUR = "#EEEEEE";
  let fallbackViews: Record<string, any>;
  let staticView: any;
  let derivedView: any;
  let expectedBorder: string;

  beforeAll(() => {
    fallbackViews = Object.fromEntries(
      FALLBACKS.map(([kind]) => [kind, viewOf([kindConfig(kind)], {}, { theme: NO_THEME_KEYS })[kind]])
    );
    staticView = viewOf([{ name: "validate", label: "Validate", color: STATIC_COLOUR }], {}, { theme: NO_THEME_KEYS });
    const { backgroundToBorder } = jest.requireActual("./styleControlConstants");
    expectedBorder = backgroundToBorder(BACKGROUND_COLOUR);
    derivedView = viewOf(
      [
        { name: "uncheckedBackground", label: "Unchecked", color: BACKGROUND_COLOUR },
        { name: "uncheckedBorder", label: "Unchecked border", depName: "uncheckedBackground", transformer: backgroundToBorder },
      ],
      {},
      { theme: NO_THEME_KEYS }
    );
  });

  it("precondition: every setting asked for is in the view, with or without a value in the theme", () => {
    expect(Object.keys(fallbackViews)).toEqual(FALLBACKS.map(([kind]) => kind));
    expect(Object.keys(staticView)).toContain("validate");
    expect(Object.keys(derivedView)).toEqual(expect.arrayContaining(["uncheckedBackground", "uncheckedBorder"]));
    expect(typeof expectedBorder).toBe("string");
  });

  it.failing.each(FALLBACKS)("COV-DEF-251 %s falls back to %j when the theme has no value", (kind, fallback) => {
    expect(fallbackViews[kind]).toBe(fallback);
  });

  it.failing("COV-DEF-251 a setting with a static colour keeps that colour when the theme has none", () => {
    expect(staticView.validate).toBe(STATIC_COLOUR);
  });

  it.failing("COV-DEF-251 a border derived from a static-colour background is derived from that colour", () => {
    expect(derivedView.uncheckedBorder).toBe(expectedBorder);
  });
});

describe("the style editor (property view)", () => {
  const EDITOR_LABEL_TIMEOUT = 5000;
  const STYLE_LABEL = trans("prop.style");

  const NAMES_WITH_ICON_TITLE: Array<[string, string]> = [
    ["radius", "Radius"],
    ["borderWidth", "Border-Width"],
    ["borderStyle", "Border-Style"],
    ["margin", "Margin"],
    ["direction", "direction"],
    ["detailSize", "detailSize"],
    ["chartOpacity", "chartOpacity"],
    ["chartBoxShadow", "chartBoxShadow"],
    ["chartBorderStyle", "chartBorderStyle"],
    ["chartBorderRadius", "chartBorderRadius"],
    ["chartBorderWidth", "chartBorderWidth"],
    ["chartTextSize", "chartTextSize"],
    ["chartTextWeight", "chartTextWeight"],
    ["chartFontFamily", "chartFontFamily"],
    ["chartFontStyle", "chartFontStyle"],
    ["animationIterationCount", "AnimationIterationCount-Type"],
    ["opacity", "Opacity-Type"],
    ["boxShadow", "BoxShadow-Type"],
    ["animation", "Animation-Type"],
    ["animationDelay", "AnimationDelay-Type"],
    ["animationDuration", "AnimationDuration-Type"],
    ["padding", "Padding"],
    ["containerHeaderPadding", "Padding"],
    ["containerSiderPadding", "Padding"],
    ["containerFooterPadding", "Padding"],
    ["containerBodyPadding", "Padding"],
    ["textSize", "Font Size"],
    ["textWeight", "Font Weight"],
    ["fontFamily", "Font Family"],
    ["textDecoration", "Text Decoration"],
    ["textTransform", "Text Transform"],
    ["fontStyle", "Font Style"],
    ["backgroundImage", "Background Image"],
    ["headerBackgroundImage", "Background Image"],
    ["footerBackgroundImage", "Background Image"],
    ["backgroundImageRepeat", "Background Image Repeat"],
    ["headerBackgroundImageRepeat", "Background Image Repeat"],
    ["footerBackgroundImageRepeat", "Background Image Repeat"],
    ["backgroundImageSize", "Background Image Size"],
    ["headerBackgroundImageSize", "Background Image Size"],
    ["footerBackgroundImageSize", "Background Image Size"],
    ["backgroundImagePosition", "Background Image Position"],
    ["headerBackgroundImagePosition", "Background Image Position"],
    ["footerBackgroundImagePosition", "Background Image Position"],
    ["backgroundImageOrigin", "Background Image Origin"],
    ["headerBackgroundImageOrigin", "Background Image Origin"],
    ["footerBackgroundImageOrigin", "Background Image Origin"],
    ["rotation", "Rotation"],
    ["lineHeight", "Line Height"],
    ["cardRadius", "Radius"],
  ];

  const configOf = (name: string) => ({ name, label: `label-${name}`, [name === "cardRadius" ? "radius" : name]: name });

  async function renderEditor(configs: readonly any[], value: Record<string, string>, ctx: Ctx = {}) {
    const Style = styleControl(configs, STYLE_KEY);
    const mounted = await mountComp(Style, value);
    function Panel() {
      const [, setVersion] = useState(0);
      useEffect(() => {
        const refresh = () => setVersion((v) => v + 1);
        mounted.container.addChangeListener(refresh);
        return () => mounted.container.removeChangeListener(refresh);
      }, []);
      return <>{(mounted.comp() as any).getPropertyView()}</>;
    }
    const view = render(
      <Providers ctx={ctx}>
        <Panel />
      </Providers>
    );
    return { mounted, view };
  }

  it.each(NAMES_WITH_ICON_TITLE)("draws a text editor with its own icon for the %s setting", async (name, iconTitle) => {
    const { view } = await renderEditor([configOf(name)], {}, { theme: { ...BASE_THEME, radius: "7px" } });

    const label = await screen.findByText(`label-${name}`);
    const row = label.closest("div[aria-describedby], div")!.parentElement!.parentElement!;
    if (iconTitle) {
      expect(within(row.parentElement!).getByTitle(iconTitle)).toBeInTheDocument();
    }
    // a text editor row, not a colour picker: it has no "customize" switch
    expect(view.container.textContent).not.toContain(trans("style.customize"));
  });

  it("draws the colour settings with the colour picker and the origin of the default colour", async () => {
    const configs = [
      { name: "background", label: "Background", color: "#ffffff" },
      { name: "border", label: "Border", depName: "background", transformer: (c: string) => c },
      { name: "text", label: "Text", depName: "background", depType: DEP_TYPE.CONTRAST_TEXT, transformer: (c: string) => c },
      { name: "accent", label: "Accent", depTheme: "primary", depType: DEP_TYPE.SELF, transformer: (c: string) => c },
    ];
    const { view } = await renderEditor(configs, {}, { theme: BASE_THEME });

    expect(await screen.findByText("Background")).toBeInTheDocument();
    // one "customize" switch per colour setting, with the message that says where the default comes from
    expect(view.container.textContent).toContain(trans("style.contrastText"));
    expect(view.container.textContent).toContain(trans("style.generated"));
    expect(view.container.textContent).toContain("#ffffff");
    expect((view.container.textContent!.match(new RegExp(trans("style.customize"), "g")) ?? []).length).toBe(configs.length);
  });

  it("shows the computed default of a setting as the placeholder of its empty editor", async () => {
    await renderEditor([configOf("radius")], {}, { theme: { ...BASE_THEME, radius: "7px" } });

    await waitFor(() => expect(document.querySelector("[aria-placeholder='7px']")).not.toBeNull(), { timeout: EDITOR_LABEL_TIMEOUT });
  });

  it("shows only the settings of the platform in use", async () => {
    const configs = [
      { name: "background", label: "Everywhere", color: "#ffffff" },
      { name: "accent", label: "Desktop only", color: "#111111", platform: "pc" },
      { name: "validate", label: "Mobile only", color: "#222222", platform: "mobile" },
    ];

    const desktop = await renderEditor(configs, {}, { theme: BASE_THEME, maxWidth: 1920 });
    expect(await screen.findByText("Everywhere")).toBeInTheDocument();
    expect(screen.getByText("Desktop only")).toBeInTheDocument();
    expect(screen.queryByText("Mobile only")).toBeNull();
    desktop.view.unmount();

    await renderEditor(configs, {}, { theme: BASE_THEME, maxWidth: 400 });
    expect(await screen.findByText("Mobile only")).toBeInTheDocument();
    expect(screen.queryByText("Desktop only")).toBeNull();
    expect(screen.getByText("Everywhere")).toBeInTheDocument();
  });

  it("offers the reset action only when a setting has a value, and a click clears every setting", async () => {
    const user = setupUser();
    const configs = [kindConfig("radius"), kindConfig("padding"), kindConfig("boxShadowColor"), { name: "background", label: "Background", color: "#ffffff" }];

    const { mounted, view } = await renderEditor(configs, { radius: "9px", padding: "4px", boxShadowColor: "#123456", background: "#FF0000" }, { theme: BASE_THEME });
    const title = (await screen.findByText(STYLE_LABEL)).parentElement!;
    const resetIcon = title.querySelector("svg")!;
    expect(resetIcon).not.toBeNull();
    expect(mounted.comp().children.radius.getView()).toBe("9px");

    await user.click(resetIcon);

    await waitFor(() => expect(mounted.comp().children.radius.getView()).toBe(""));
    expect(mounted.comp().children.padding.getView()).toBe("");
    expect(mounted.comp().children.boxShadowColor.getView()).toBe("");
    expect(mounted.comp().children.background.getView()).toBe("");
    // nothing left to reset: the action goes away
    await waitFor(() => expect(within(view.container).getByText(STYLE_LABEL).parentElement!.querySelector("svg")).toBeNull());
  });

  it("has no reset action while every setting is empty", async () => {
    await renderEditor([kindConfig("radius")], {}, { theme: BASE_THEME });
    const title = (await screen.findByText(STYLE_LABEL)).parentElement!;
    expect(title.querySelector("svg")).toBeNull();
  });
});
