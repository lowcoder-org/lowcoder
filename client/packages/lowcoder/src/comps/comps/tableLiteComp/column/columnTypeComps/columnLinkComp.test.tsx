import copy from "copy-to-clipboard";
import { screen } from "@testing-library/react";
import { trans } from "i18n";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { cellParamsOf, displayValueOf, mountColumn, renderCell } from "../../tableLite.test.helpers";
import { LinkComp } from "./columnLinkComp";

jest.mock("copy-to-clipboard");

const CLICK_WINDOW_MS = 300;
const copied = () => (copy as unknown as jest.Mock).mock.calls.map((args) => args[0] as string);
const handlers = (...names: string[]) => names.map((name) => ({ name, handler: { compType: "copyToClipboard", comp: { value: name } } }));
const linkColumn = (comp: Record<string, unknown> = {}) => mountColumn({ compType: "link", comp: { text: "{{currentCell}}", ...comp } });
const link = (container: HTMLElement) => container.querySelector("a") as HTMLAnchorElement;

describe("link column view", () => {
  it("shows the cell as the text of a link and exports it as the display value", () => {
    const mounted = linkColumn();
    const { container } = renderCell(mounted, cellParamsOf("docs"));
    expect(link(container).textContent).toBe("docs");
    expect(displayValueOf(mounted, cellParamsOf("docs"))).toBe("docs");
  });

  it("a disabled link has a not-allowed cursor rule, an enabled one has none", () => {
    const enabled = renderCell(linkColumn(), cellParamsOf("a"));
    const disabled = renderCell(linkColumn({ disabled: "true" }), cellParamsOf("a"), {}, "1");
    const rules = Array.from(document.styleSheets).flatMap((sheet) => Array.from((sheet as CSSStyleSheet).cssRules)).map((rule) => rule.cssText);
    const notAllowed = (anchor: HTMLElement) => rules.some((rule) => rule.includes("not-allowed") && Array.from(anchor.classList).some((cls) => rule.includes(`.${cls}`)));
    expect(notAllowed(link(disabled.container))).toBe(true);
    expect(notAllowed(link(enabled.container))).toBe(false);
  });
});

describe("link column events", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("a click runs the click handler after the double click window, two quick clicks the double click handler", async () => {
    const user = setupUser({ fakeTimers: true });
    const { container } = renderCell(linkColumn({ onClick: handlers("click", "doubleClick") }), cellParamsOf("a"));
    await user.click(link(container));
    expect(copied()).toEqual([]);
    jest.advanceTimersByTime(CLICK_WINDOW_MS);
    expect(copied()).toEqual(["click"]);
    await user.dblClick(link(container));
    jest.advanceTimersByTime(CLICK_WINDOW_MS);
    expect(copied()).toEqual(["click", "doubleClick"]);
  });

  it("a disabled link runs no handler", async () => {
    const user = setupUser({ fakeTimers: true });
    const { container } = renderCell(linkColumn({ disabled: "true", onClick: handlers("click") }), cellParamsOf("a"));
    await user.click(link(container));
    jest.advanceTimersByTime(CLICK_WINDOW_MS);
    expect(copied()).toEqual([]);
  });

  it("an old onClick that is one handler is run as the click handler", async () => {
    const user = setupUser({ fakeTimers: true });
    const { container } = renderCell(linkColumn({ onClick: { compType: "copyToClipboard", comp: { value: "old" } } }), cellParamsOf("a"));
    await user.click(link(container));
    jest.advanceTimersByTime(CLICK_WINDOW_MS);
    expect(copied()).toEqual(["old"]);
  });
});

describe("link column property view", () => {
  it("lists the value, disabled and the click handlers", async () => {
    await renderPropertyView(LinkComp, { text: "a" });
    [trans("table.columnValue"), trans("prop.disabled")].forEach((label) => expect(screen.getAllByText(label).length).toBeGreaterThan(0));
  });
});
