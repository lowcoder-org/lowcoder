import { isValidColor } from "lowcoder-design";
import { colord } from "colord";
import * as constants from "./styleControlConstants";
import {
  backgroundToBorder,
  calendarBackgroundToBorder,
  contrastBackground,
  contrastColor,
  contrastText,
  getLineHeightValue,
  handleToCalendarHeadSelectBg,
  handleToCalendarToday,
  handleToHeadBg,
  handleToHoverRow,
  handleToSelectedRow,
  heightCalculator,
  marginCalculator,
  SURFACE_COLOR,
  widthCalculator,
} from "./styleControlConstants";

const WHITE = "#FFFFFF";
const BLACK = "#000000";
const DARK_GREY = "#333333";
const LIGHT_GREY = "#EEEEEE";
const TRANSPARENT = "#00000000";
const TEXT_DARK = "#222222";
const TEXT_LIGHT = "#FFFFFF";
const SECOND_SURFACE = "#D7D9E0";
const THEME_PRIMARY = "#3377FF";

const brightness = (color: string) => colord(color).brightness();

type ConfigLike = {
  name: string;
  label: string;
  depName?: string;
  depTheme?: string;
  depType?: string;
  transformer?: (color: string, ...rest: string[]) => string;
};

/** Every exported style list of the module (arrays of configs), by export name. */
const styleLists: Array<[string, ConfigLike[]]> = Object.entries(constants)
  .filter(([, value]) => Array.isArray(value) && value.length > 0 && (value as any[]).every((c) => c && c.name && c.label))
  .map(([key, value]) => [key, value as unknown as ConfigLike[]]);

describe("colour helpers", () => {
  it("contrastText picks the light text on a dark background and the dark text on a light one", () => {
    expect(contrastText(BLACK, TEXT_DARK, TEXT_LIGHT)).toBe(TEXT_LIGHT);
    expect(contrastText(DARK_GREY, TEXT_DARK, TEXT_LIGHT)).toBe(TEXT_LIGHT);
    expect(contrastText(WHITE, TEXT_DARK, TEXT_LIGHT)).toBe(TEXT_DARK);
    expect(contrastText(LIGHT_GREY, TEXT_DARK, TEXT_LIGHT)).toBe(TEXT_DARK);
  });

  it("contrastText treats an empty or fully transparent hex background as light", () => {
    expect(contrastText("", TEXT_DARK, TEXT_LIGHT)).toBe(TEXT_DARK);
    expect(contrastText(TRANSPARENT, TEXT_DARK, TEXT_LIGHT)).toBe(TEXT_DARK);
  });

  it("contrastBackground lightens a dark colour and darkens a light one, by the given amount", () => {
    expect(brightness(contrastBackground(DARK_GREY))).toBeGreaterThan(brightness(DARK_GREY));
    expect(brightness(contrastBackground(LIGHT_GREY))).toBeLessThan(brightness(LIGHT_GREY));
    const small = contrastBackground(LIGHT_GREY, 0.05);
    const large = contrastBackground(LIGHT_GREY, 0.3);
    expect(brightness(large)).toBeLessThan(brightness(small));
  });

  it("contrastColor moves a dark colour up and a light colour down in brightness", () => {
    expect(brightness(contrastColor(DARK_GREY))).toBeGreaterThan(brightness(DARK_GREY));
    expect(brightness(contrastColor(LIGHT_GREY))).toBeLessThan(brightness(LIGHT_GREY));
  });

  it("backgroundToBorder gives the grey border for the white surface and a darker shade otherwise", () => {
    expect(SURFACE_COLOR).toBe(WHITE);
    expect(backgroundToBorder(WHITE)).toBe(SECOND_SURFACE);
    expect(backgroundToBorder("white")).toBe(SECOND_SURFACE);
    expect(backgroundToBorder("rgb(255, 255, 255)")).toBe(SECOND_SURFACE);
    const border = backgroundToBorder(LIGHT_GREY);
    expect(brightness(border)).toBeLessThan(brightness(LIGHT_GREY));
    expect(border).not.toBe(SECOND_SURFACE);
  });

  it("calendarBackgroundToBorder keeps the white rule and darkens more than backgroundToBorder", () => {
    expect(calendarBackgroundToBorder(WHITE)).toBe(SECOND_SURFACE);
    expect(brightness(calendarBackgroundToBorder(LIGHT_GREY))).toBeLessThan(brightness(backgroundToBorder(LIGHT_GREY)));
  });

  it("handleToHoverRow and handleToCalendarToday return translucent overlays chosen by brightness", () => {
    expect(handleToHoverRow(DARK_GREY)).toBe("#FFFFFF23");
    expect(handleToHoverRow(LIGHT_GREY)).toBe("#00000007");
    expect(handleToCalendarToday(DARK_GREY)).toBe("#FFFFFF33");
    expect(handleToCalendarToday(LIGHT_GREY)).toBe("#0000000c");
  });

  it("handleToSelectedRow tints the white surface with the primary colour, else overlays by brightness", () => {
    expect(handleToSelectedRow(WHITE)).toBe(`${THEME_PRIMARY}16`);
    expect(handleToSelectedRow(WHITE, "#ff0000")).toBe("#FF000016");
    expect(handleToSelectedRow(DARK_GREY)).toBe("#FFFFFF33");
    expect(handleToSelectedRow(LIGHT_GREY)).toBe("#00000011");
  });

  it("handleToHeadBg darkens white, turns black into white, darkens dark colours and lightens light ones", () => {
    expect(brightness(handleToHeadBg(WHITE))).toBeLessThan(brightness(WHITE));
    expect(handleToHeadBg(BLACK)).toBe(WHITE);
    expect(brightness(handleToHeadBg(DARK_GREY))).toBeLessThan(brightness(DARK_GREY));
    expect(brightness(handleToHeadBg("#CCCCCC"))).toBeGreaterThan(brightness("#CCCCCC"));
  });

  it("handleToCalendarHeadSelectBg maps white to the fixed grey and otherwise shades the colour", () => {
    expect(handleToCalendarHeadSelectBg(WHITE)).toBe("#E1E3EB");
    expect(handleToCalendarHeadSelectBg(DARK_GREY)).toBe(contrastBackground(DARK_GREY, 0.15));
    expect(brightness(handleToCalendarHeadSelectBg(DARK_GREY))).toBeGreaterThan(brightness(DARK_GREY));
  });
});

describe("getLineHeightValue", () => {
  it("turns a number into pixels and ignores the theme", () => {
    expect(getLineHeightValue({ lineHeight: "30px" } as any, 20)).toBe("20px");
  });

  it("uses the theme line height for a string value, and the value itself when the theme has none", () => {
    expect(getLineHeightValue({ lineHeight: "30px" } as any, "normal")).toBe("30px");
    expect(getLineHeightValue({} as any, "normal")).toBe("normal");
  });
});

describe("margin calculators", () => {
  it.each([
    ["10px", "calc(100% - 20px)"],
    ["10", "calc(100% - 20px)"],
    ["10%", "calc(100% - 20%)"],
    ["5px 10px", "calc(100% - 20px)"],
    ["1px 2px 3px", "calc(100% - 4px)"],
    ["1px 2px 3px 4px", "calc(100% - 2px - 4px)"],
    ["1px  2px   3px 4px", "calc(100% - 2px - 4px)"],
  ])("widthCalculator(%j) subtracts the horizontal margins", (margin, expected) => {
    expect(widthCalculator(margin)).toBe(expected);
  });

  it("widthCalculator treats a missing value as zero horizontal margins", () => {
    expect(widthCalculator(undefined as unknown as string)).toBe("calc(100% - 0px - 0px)");
  });

  it.each([
    ["10px", "calc(100% - 20px)"],
    ["5px 10px", "calc(100% - 10px)"],
    ["1px 2px 3px", "calc(100% - 1px - 3px)"],
    ["1px 2px 3px 4px", "calc(100% - 1px - 3px)"],
    ["50%", "calc(100% - 100%)"],
  ])("heightCalculator(%j) subtracts the vertical margins", (margin, expected) => {
    expect(heightCalculator(margin)).toBe(expected);
  });

  it("heightCalculator has no value for a missing margin", () => {
    expect(heightCalculator(undefined as unknown as string)).toBeUndefined();
  });

  it.each([
    ["10px", 20],
    ["5px 10px", 10],
    ["1px 2px 3px", 4],
    ["1px 2px 3px 4px", 4],
    ["7", 14],
  ])("marginCalculator(%j) is the vertical margin total %d", (margin, expected) => {
    expect(marginCalculator(margin)).toBe(expected);
  });

  it("marginCalculator of a missing margin is zero", () => {
    expect(marginCalculator(undefined as unknown as string)).toBe(0);
  });

  // COV-DEF-254: margin calculators drop decimals, signs and a missing number (plans/coverage-defects.md)
  it("keeps a plain integer margin working next to the decimal case below (fix-agnostic precondition)", () => {
    expect(widthCalculator("4px")).toBe("calc(100% - 8px)");
    expect(heightCalculator("4px")).toBe("calc(100% - 8px)");
  });

  it.failing("COV-DEF-254 widthCalculator keeps the decimal part of a margin", () => {
    // 1.5px margin on both sides is 3px: calc(100% - 3px)
    expect(widthCalculator("1.5px")).toBe("calc(100% - 3px)");
  });

  it.failing("COV-DEF-254 heightCalculator keeps the unit of a decimal margin", () => {
    expect(heightCalculator("1.5px")).toBe("calc(100% - 3px)");
  });

  it.failing("COV-DEF-254 widthCalculator keeps the sign of a negative margin", () => {
    expect(widthCalculator("-4px")).toBe("calc(100% - -8px)");
  });

  it.failing("COV-DEF-254 widthCalculator ignores spaces around a single margin", () => {
    expect(widthCalculator("  8px  ")).toBe("calc(100% - 16px)");
  });

  it.failing("COV-DEF-254 widthCalculator of an empty margin is a valid length", () => {
    expect(widthCalculator("")).not.toContain("NaN");
  });
});

describe("style config lists", () => {
  it("exports the style lists of the components (a table to iterate over)", () => {
    const names = styleLists.map(([key]) => key);
    console.log(`[styleControlConstants.test] ${names.length} style lists, e.g. ${names.slice(0, 5).join(", ")}`);
    expect(names).toEqual(expect.arrayContaining(["ButtonStyle", "CheckboxStyle", "TableStyle", "SwitchStyle", "SegmentStyle"]));
  });

  it("gives every dependent colour a transformer that yields a valid colour for light, dark, white and transparent input", () => {
    const inputs = [WHITE, BLACK, DARK_GREY, LIGHT_GREY, THEME_PRIMARY];
    let checked = 0;
    const invalid: string[] = [];
    const seen = new Set<Function>();
    styleLists.forEach(([listName, list]) =>
      list
        .filter((config) => config.depName || config.depTheme)
        .forEach((config) => {
          expect(typeof config.transformer).toBe("function");
          if (seen.has(config.transformer!)) {
            return;
          }
          seen.add(config.transformer!);
          inputs.forEach((input) => {
            const out = config.transformer!(input, TEXT_DARK, TEXT_LIGHT);
            checked += 1;
            if (typeof out !== "string" || !isValidColor(out)) {
              invalid.push(`${listName}.${config.name}(${input}) -> ${out}`);
            }
          });
        })
    );
    console.log(`[styleControlConstants.test] ${seen.size} distinct transformers, ${checked} calls, invalid: ${JSON.stringify(invalid)}`);
    expect(checked).toBeGreaterThan(50);
    expect(invalid).toEqual([]);
  });

  // COV-DEF-253: a transparent calendar background yields an invalid selection colour (plans/coverage-defects.md)
  it("gives a calendar selection colour for an opaque background (fix-agnostic precondition)", () => {
    const select = (constants.CalendarStyle as unknown as ConfigLike[]).find((c) => c.name === "selectBackground");
    expect(select).toBeDefined();
    expect(isValidColor(select!.transformer!(LIGHT_GREY))).toBe(true);
  });

  describe("COV-DEF-253 transparent background", () => {
    let transparentSelection: string;
    beforeEach(() => {
      const select = (constants.CalendarStyle as unknown as ConfigLike[]).find((c) => c.name === "selectBackground")!;
      transparentSelection = select.transformer!(TRANSPARENT);
    });

    it("precondition: the transformer returns a string for a transparent background", () => {
      expect(typeof transparentSelection).toBe("string");
    });

    it.failing("COV-DEF-253 gives a valid calendar selection colour for a transparent background", () => {
      expect(isValidColor(transparentSelection)).toBe(true);
    });
  });

  it("makes the contrast-text configs lighter on a dark background than on a light one", () => {
    const contrast = styleLists.flatMap(([, list]) => list).filter((config) => config.depType === "contrastText" && ["contrastText", "handleCalendarText"].includes(config.transformer?.name ?? ""));
    expect(contrast.length).toBeGreaterThan(10);
    contrast.forEach((config) => {
      const onDark = config.transformer!(BLACK, TEXT_DARK, TEXT_LIGHT);
      const onLight = config.transformer!(WHITE, TEXT_DARK, TEXT_LIGHT);
      expect(brightness(onDark)).toBeGreaterThan(brightness(onLight));
    });
    expect(contrastText(BLACK, TEXT_DARK, TEXT_LIGHT)).toBe(TEXT_LIGHT);
  });

  it("derives the unchecked colours of a switch from its background: white gives the fixed grey", () => {
    const unchecked = (constants.SwitchStyle as unknown as ConfigLike[]).find((c) => c.transformer && /unchecked/i.test(c.name));
    expect(unchecked).toBeDefined();
    expect(unchecked!.transformer!(WHITE)).toBe(SECOND_SURFACE);
    expect(brightness(unchecked!.transformer!(LIGHT_GREY))).toBeLessThan(brightness(LIGHT_GREY));
  });

  it("keeps the plain names of a representative list unique (fix-agnostic precondition)", () => {
    const names = (constants.ButtonStyle as unknown as ConfigLike[]).map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
  });

  // COV-DEF-252: a style list that names the same property twice (plans/coverage-defects.md)
  it.failing("COV-DEF-252 lists each style property once per component", () => {
    const duplicated = styleLists
      .map(([key, list]) => [key, list.map((c) => c.name).filter((n, i, all) => all.indexOf(n) !== i)] as const)
      .filter(([, dup]) => dup.length > 0)
      .map(([key, dup]) => `${key}: ${dup.join(",")}`);
    console.log(`[styleControlConstants.test] lists with a repeated property name: ${JSON.stringify(duplicated)}`);
    expect(duplicated).toEqual([]);
  });

  it("builds the disabled variants from the shared disabled fields plus the extras", () => {
    const extra = { name: "extra", label: "Extra", color: "#123456" } as const;
    const withExtra = constants.withDisabled([extra]);
    expect(withExtra.map((c) => c.name)).toEqual(["disabledBackground", "disabledText", "disabledBorder", "extra"]);
    expect(constants.withDisabled().map((c) => c.name)).toEqual(["disabledBackground", "disabledText", "disabledBorder"]);
    expect(constants.withDisabledSlider([extra]).map((c) => c.name)).toEqual(["disabledFill", "disabledTrack", "extra"]);
    const disabledText = constants.DISABLED_STYLE_FIELDS[1] as unknown as ConfigLike;
    expect(brightness(disabledText.transformer!(DARK_GREY))).toBeGreaterThan(brightness(DARK_GREY));
  });
});
