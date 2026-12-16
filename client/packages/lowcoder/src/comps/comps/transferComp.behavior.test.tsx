import { screen, waitFor, cleanup } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { transferComp } from "comps/comps/transferComp";
import { renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { restoreProperty } from "test/teardown.test.helpers";
import { firedEvents, recordedEvents, stubResizeObserverWithSize } from "test/displayComps/displayComps.test.helpers";

jest.mock("copy-to-clipboard");

beforeEach(() => {
  stubMatchMedia(false);
});

const ITEMS = [
  { key: "a", title: "Apple" },
  { key: "b", title: "banana" },
  { key: "c", title: "Cherry" },
  { key: "d", title: "apricot" },
];
const withItems = (extra: Record<string, unknown> = {}) => ({
  items: { defaultValue: JSON.stringify(ITEMS) },
  onEvent: recordedEvents("change", "search", "selectedChange"),
  ...extra,
});

const lists = () => Array.from(document.querySelectorAll(".ant-transfer-list")) as HTMLElement[];
const titlesIn = (list: HTMLElement) =>
  Array.from(list.querySelectorAll(".ant-transfer-list-content-item")).map((item) => item.textContent);
const checkboxOf = (title: string) =>
  screen.getByText(title).closest(".ant-transfer-list-content-item")!.querySelector("input") as HTMLInputElement;
const moveRight = () => document.querySelectorAll(".ant-transfer-operation button")[0] as HTMLButtonElement;
const moveLeft = () => document.querySelectorAll(".ant-transfer-operation button")[1] as HTMLButtonElement;

describe("transferComp behaviour", () => {
  it("lists every item on the left until some are moved", async () => {
    await renderCompView(transferComp, withItems());
    expect(titlesIn(lists()[0])).toEqual(["Apple", "banana", "Cherry", "apricot"]);
    expect(titlesIn(lists()[1])).toEqual([]);
  });

  it("selects an item and reports the selection with a selectedChange event", async () => {
    const user = setupUser();
    const rendered = await renderCompView(transferComp, withItems());

    await user.click(checkboxOf("banana"));
    await rendered.settle();

    expect(rendered.comp().exposingValues.selectedKeys).toEqual(["b"]);
    await waitFor(() => expect(firedEvents()).toEqual(["selectedChange"]));
  });

  it("moves the selected items to the right, exposing their keys and objects, and fires change", async () => {
    const user = setupUser();
    const rendered = await renderCompView(transferComp, withItems());
    await user.click(checkboxOf("Cherry"));
    await rendered.settle();
    await user.click(checkboxOf("Apple"));
    await rendered.settle();

    await user.click(moveRight());
    await rendered.settle();

    expect(titlesIn(lists()[1]).sort()).toEqual(["Apple", "Cherry"]);
    expect(titlesIn(lists()[0])).toEqual(["banana", "apricot"]);
    const exposed = rendered.comp().exposingValues;
    expect([...exposed.targetKeys].sort()).toEqual(["a", "c"]);
    expect(exposed.targetObject.map((item: any) => item.title).sort()).toEqual(["Apple", "Cherry"]);
    await waitFor(() => expect(firedEvents()).toContain("change"));
  });

  it("moves items back to the left", async () => {
    const user = setupUser();
    const rendered = await renderCompView(transferComp, withItems({ targetKeys: { defaultValue: '["a","b"]' } }));
    expect(titlesIn(lists()[1])).toEqual(["Apple", "banana"]);

    await user.click(checkboxOf("Apple"));
    await rendered.settle();
    await user.click(moveLeft());
    await rendered.settle();

    expect(titlesIn(lists()[1])).toEqual(["banana"]);
    expect(rendered.comp().exposingValues.targetKeys).toEqual(["b"]);
  });

  it("offers no way back to the left in one-way mode", async () => {
    await renderCompView(transferComp, withItems({ oneWay: true }));
    expect(document.querySelectorAll(".ant-transfer-operation button")).toHaveLength(1);
  });

  it("filters ignoring case by default and exposes the search", async () => {
    const user = setupUser();
    const rendered = await renderCompView(transferComp, withItems());

    await user.type(lists()[0].querySelector("input[type='text'], .ant-transfer-list-search input") as HTMLElement, "AP");
    await rendered.settle();

    expect(titlesIn(lists()[0])).toEqual(["Apple", "apricot"]);
    expect(rendered.comp().exposingValues.searchInfo).toEqual(["left", "AP"]);
    expect(firedEvents()).toContain("search");
  });

  it("filters matching the case when caseSensitive is on", async () => {
    const user = setupUser();
    await renderCompView(transferComp, withItems({ caseSensitive: true }));

    await user.type(lists()[0].querySelector(".ant-transfer-list-search input") as HTMLElement, "ap");

    expect(titlesIn(lists()[0])).toEqual(["apricot"]);
  });

  it.each([{ caseSensitive: false }, { caseSensitive: true }])(
    "never matches an item without a title in a search (caseSensitive $caseSensitive)",
    async ({ caseSensitive }) => {
      const user = setupUser();
      await renderCompView(transferComp, {
        items: { defaultValue: JSON.stringify([...ITEMS, { key: "z" }]) },
        caseSensitive,
      });

      await user.type(lists()[0].querySelector(".ant-transfer-list-search input") as HTMLElement, "e");

      expect(titlesIn(lists()[0])).toEqual(["Apple", "Cherry"]);
    }
  );

  it("sizes the lists to the measured size of its container", async () => {
    const reportSize = stubResizeObserverWithSize();
    restoreProperty(Element.prototype, "clientWidth", Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth"));
    restoreProperty(Element.prototype, "clientHeight", Object.getOwnPropertyDescriptor(Element.prototype, "clientHeight"));
    Object.defineProperty(Element.prototype, "clientWidth", { configurable: true, get: () => 420 });
    Object.defineProperty(Element.prototype, "clientHeight", { configurable: true, get: () => 260 });
    await renderCompView(transferComp, withItems());
    expect(lists()[0]).not.toHaveStyle({ width: "420px" });

    reportSize({ width: 420, height: 260 });

    await waitFor(() => expect(lists()[0]).toHaveStyle({ width: "420px", height: "260px" }));
  });

  it("hides the search boxes when search is off", async () => {
    await renderCompView(transferComp, withItems({ showSearch: false }));
    expect(document.querySelector(".ant-transfer-list-search")).toBeNull();
  });

  it("pages the lists by the page size when pagination is on", async () => {
    await renderCompView(transferComp, withItems({ pagination: true, pageSize: 2 }));
    expect(titlesIn(lists()[0])).toEqual(["Apple", "banana"]);
    expect(document.querySelector(".ant-transfer-list-pagination")).not.toBeNull();
  });

  it("does not page without pagination", async () => {
    await renderCompView(transferComp, withItems({ pageSize: 2 }));
    expect(titlesIn(lists()[0])).toHaveLength(ITEMS.length);
    expect(document.querySelector(".ant-transfer-list-pagination")).toBeNull();
  });

  it("falls back to ten per page when the page size is 0", async () => {
    const MANY = Array.from({ length: 12 }, (_, index) => ({ key: `k${index}`, title: `Row ${index}` }));
    const user = setupUser();
    await renderCompView(transferComp, { items: { defaultValue: JSON.stringify(MANY) }, pagination: true, pageSize: 0 });
    expect(titlesIn(lists()[0])).toEqual(MANY.slice(0, 10).map((row) => row.title));

    await user.click(lists()[0].querySelector(".ant-pagination-next") as HTMLElement);

    expect(titlesIn(lists()[0])).toEqual(MANY.slice(10).map((row) => row.title));
  });

  it("exposes nothing about target objects while no item was moved", async () => {
    const rendered = await renderCompView(transferComp, withItems());
    expect(rendered.comp().exposingValues.targetObject).toEqual([]);
  });

  it("uses the configured titles for the two lists", async () => {
    await renderCompView(transferComp, withItems({ sourceTitle: "From", targetTitle: "To" }));
    expect(screen.getByText("From")).toBeInTheDocument();
    expect(screen.getByText("To")).toBeInTheDocument();
  });

  it("starts with seven default items", async () => {
    await renderCompView(transferComp, {});
    expect(titlesIn(lists()[0])).toHaveLength(7);
  });
});

describe("transferComp model and property view", () => {
  it("never grows with its content", async () => {
    const rendered = await renderCompView(transferComp, {});
    expect(rendered.comp().autoHeight()).toBe(false);
  });

  it("shows the case option only while search is on, and the page size only while paging", async () => {
    await renderPropertyView(transferComp, { showSearch: false }, { editorModeStatus: "both" });
    expect(screen.queryByText(trans("transfer.caseSensitive"))).toBeNull();
    expect(screen.queryByText(trans("transfer.pageSize"))).toBeNull();
    cleanup();

    await renderPropertyView(transferComp, { pagination: true }, { editorModeStatus: "both" });
    expect(screen.getByText(trans("transfer.caseSensitive"))).toBeInTheDocument();
    expect(screen.getByText(trans("transfer.pageSize"))).toBeInTheDocument();
    expect(screen.getAllByText(sectionNames.interaction).length).toBeGreaterThan(0);
  });
});
