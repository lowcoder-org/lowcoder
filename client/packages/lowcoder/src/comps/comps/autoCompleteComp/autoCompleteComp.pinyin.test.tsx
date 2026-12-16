import { act, screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { AutoCompleteComp } from "comps/comps/autoCompleteComp/autoCompleteComp";
import { checkMentionListData, checkUserInfoData } from "comps/comps/autoCompleteComp/autoCompleteConstants";
import { renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";

// The Chinese environment of the comp (pinyin search) is selected by `getDayJSLocale()`, which reads the module-level
// language of the app. That boundary is replaced here; the pinyin conversion itself (`String.prototype.spell`) is not
// defined anywhere in the repository (observed: no definition under src/), so a table-driven stand-in plays the library.
jest.mock("i18n/dayjsLocale", () => ({ getDayJSLocale: () => "zh-cn" }));

const SHANGHAI = "上海";
const BEIJING = "北京";
const ITEMS = [
  { value: "2-ShangHai", label: SHANGHAI },
  { value: "1-BeiJing", label: BEIJING },
];
const ITEMS_JSON = JSON.stringify(ITEMS);
const PINYIN: Record<string, { first: string; complete: string }> = {
  [SHANGHAI]: { first: "sh", complete: "shanghai" },
  [BEIJING]: { first: "bj", complete: "beijing" },
  "2-ShangHai": { first: "2-sh", complete: "2-shanghai" },
  "1-BeiJing": { first: "1-bj", complete: "1-beijing" },
};
const DRAIN_MS = 300;

const field = () => screen.getByRole("combobox") as HTMLInputElement;
const listed = () =>
  document.querySelector(".ant-select-dropdown:not(.ant-select-dropdown-hidden)")
    ? Array.from(document.querySelectorAll(".ant-select-item-option")).map((node) => node.textContent)
    : [];

beforeEach(() => {
  const original = Object.getOwnPropertyDescriptor(String.prototype, "spell");
  Object.defineProperty(String.prototype, "spell", {
    configurable: true,
    writable: true,
    value: function (this: string, mode?: "first") {
      const entry = PINYIN[String(this)];
      return entry ? (mode === "first" ? entry.first : entry.complete) : String(this);
    },
  });
  registerRestorer(() => {
    if (original) {
      Object.defineProperty(String.prototype, "spell", original);
    } else {
      delete (String.prototype as any).spell;
    }
  });
  jest.useFakeTimers();
  registerRestorer(() => {
    act(() => {
      jest.advanceTimersByTime(DRAIN_MS);
    });
    jest.useRealTimers();
  });
});

describe("AutoCompleteComp pinyin search in a Chinese environment", () => {
  it.each([
    { name: "the first letters of the label", config: { searchFirstPY: true, searchCompletePY: false }, typed: "sh", expected: [SHANGHAI] },
    { name: "the complete pinyin of the label", config: { searchFirstPY: false, searchCompletePY: true }, typed: "beij", expected: [BEIJING] },
    { name: "neither pinyin when both are off", config: { searchFirstPY: false, searchCompletePY: false }, typed: "sh", expected: [] },
    { name: "the first letters of the value when the label is not the only field", config: { searchLabelOnly: false, searchFirstPY: true }, typed: "2-sh", expected: [SHANGHAI] },
    { name: "the complete pinyin of the value when the label is not the only field", config: { searchLabelOnly: false, searchFirstPY: false, searchCompletePY: true }, typed: "1-beij", expected: [BEIJING] },
    { name: "the value pinyin not at all when only the label is searched", config: { searchLabelOnly: true, searchFirstPY: false, searchCompletePY: true }, typed: "1-beij", expected: [] },
  ])("finds options by $name", async ({ config, typed, expected }) => {
    const user = setupUser({ fakeTimers: true });
    await renderCompView(AutoCompleteComp, { items: ITEMS_JSON, ...config });
    await user.type(field(), typed);
    await waitFor(() => expect(listed()).toEqual(expected));
  });

  it("matches the plain text before consulting the pinyin", async () => {
    const user = setupUser({ fakeTimers: true });
    await renderCompView(AutoCompleteComp, { items: ITEMS_JSON });
    await user.type(field(), BEIJING.slice(0, 1));
    await waitFor(() => expect(listed()).toEqual([BEIJING]));
  });

  it("matches the value in its own case when case is not ignored", async () => {
    const user = setupUser({ fakeTimers: true });
    await renderCompView(AutoCompleteComp, { items: ITEMS_JSON, searchLabelOnly: false, ignoreCase: false, searchFirstPY: false });
    await user.type(field(), "ShangH");
    await waitFor(() => expect(listed()).toEqual([SHANGHAI]));
  });

  it("offers the pinyin options in the property view only while filtering is on", async () => {
    await renderPropertyView(AutoCompleteComp, { filterOptionsByInput: true });
    expect(screen.getAllByText(trans("autoComplete.searchFirstPY")).length).toBeGreaterThan(0);
    expect(screen.getAllByText(trans("autoComplete.searchCompletePY")).length).toBeGreaterThan(0);
  });
});

describe("autoCompleteConstants helpers", () => {
  it("checkUserInfoData accepts a name with an optional avatar and rejects a missing name or a non-string avatar", () => {
    const info = { name: "Ann", avatar: "a.png" };
    expect(checkUserInfoData(info)).toBe(info);
    expect(checkUserInfoData({ name: "Ann" })).toEqual({ name: "Ann" });
    expect(() => checkUserInfoData({ avatar: "a.png" })).toThrow();
    expect(() => checkUserInfoData({ name: "Ann", avatar: 3 })).toThrow();
  });

  it("checkMentionListData turns an empty string into {} and requires string arrays", () => {
    expect(checkMentionListData("")).toEqual({});
    const list = { "@": ["a"] };
    expect(checkMentionListData(list)).toBe(list);
    expect(() => checkMentionListData({ "@": [1] })).toThrow();
  });
});
