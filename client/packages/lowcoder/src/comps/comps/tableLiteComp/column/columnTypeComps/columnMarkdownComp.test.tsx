import copy from "copy-to-clipboard";
import { screen } from "@testing-library/react";
import { trans } from "i18n";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { cellParamsOf, displayValueOf, mountColumn, renderCell } from "../../tableLite.test.helpers";
import { ColumnMarkdownComp } from "./columnMarkdownComp";

jest.mock("copy-to-clipboard");

const copied = () => (copy as unknown as jest.Mock).mock.calls.map((args) => args[0] as string);
const MARKDOWN = "**bold** and a [link](https://example.test)";
const markdownColumn = (comp: Record<string, unknown> = {}) => mountColumn({ compType: "markdown", comp: { text: "{{currentCell}}", ...comp } });

describe("markdown column view", () => {
  it("hands the cell value to the markdown renderer and exports the raw text as the display value", async () => {
    // the markdown parser is a test-wide stub (config/test/mocks/react-markdown.js): the cell hands the raw text to it
    const mounted = markdownColumn();
    renderCell(mounted, cellParamsOf(MARKDOWN));
    expect(await screen.findByText(MARKDOWN)).toBeInTheDocument();
    expect(displayValueOf(mounted, cellParamsOf(MARKDOWN))).toBe(MARKDOWN);
  });

  it("a click on the text runs the click handler of the column", async () => {
    const user = setupUser();
    renderCell(markdownColumn({ onEvent: [{ name: "click", handler: { compType: "copyToClipboard", comp: { value: "md" } } }] }), cellParamsOf(MARKDOWN));
    await user.click(await screen.findByText(MARKDOWN));
    expect(copied()).toEqual(["md"]);
  });

  it("a click on a markdown cell without handlers does nothing", async () => {
    const user = setupUser();
    renderCell(markdownColumn(), cellParamsOf(MARKDOWN));
    await user.click(await screen.findByText(MARKDOWN));
    expect(copied()).toEqual([]);
  });
});

describe("markdown column property view", () => {
  it("lists the value and the event handlers", async () => {
    await renderPropertyView(ColumnMarkdownComp, {});
    expect(screen.getAllByText(trans("table.columnValue")).length).toBeGreaterThan(0);
  });
});
