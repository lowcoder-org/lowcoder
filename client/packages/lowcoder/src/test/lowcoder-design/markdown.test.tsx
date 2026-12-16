import { render, screen } from "@testing-library/react";
import { TacoMarkDown } from "lowcoder-design/src/components/markdown";
import MarkdownTooltip from "lowcoder-design/src/components/MarkdownTooltip";

// The shared jest config replaces `react-markdown` with a mock that prints its text as it is
// (client/config/test/mocks/react-markdown.js). This file puts the real renderer back, because what TacoMarkDown adds
// (the link target, the sanitising of raw html) can only be seen through it. Only the mapping is bypassed: the module
// is loaded from node_modules by its path.
jest.mock("react-markdown", () => jest.requireActual("../../../../../node_modules/react-markdown/index.js"));

async function renderMarkdown(text: string) {
  const view = render(<TacoMarkDown>{text}</TacoMarkDown>);
  await screen.findByText("ready"); // every sample ends with this marker line
  return view;
}

describe("[TacoMarkDown] rendering", () => {
  it("shows a loading placeholder first and the markdown once the renderer has loaded", async () => {
    render(<TacoMarkDown>{"# Title\n\nready"}</TacoMarkDown>);
    expect(screen.getByText("Loading...")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { level: 1, name: "Title" })).toBeInTheDocument();
    expect(screen.queryByText("Loading...")).not.toBeInTheDocument();
  });

  it("wraps the result in the markdown-body class", async () => {
    const { container } = await renderMarkdown("plain\n\nready");
    expect(container.querySelector(".markdown-body")).not.toBeNull();
  });

  it("renders GitHub flavoured tables and strike through", async () => {
    await renderMarkdown("| a | b |\n|---|---|\n| 1 | 2 |\n\n~~gone~~\n\nready");
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "a" })).toBeInTheDocument();
    expect(screen.getByText("gone").tagName.toLowerCase()).toBe("del");
  });
});

describe("[TacoMarkDown] links", () => {
  it("opens every link in a new tab without giving the page to the target", async () => {
    await renderMarkdown("[docs](https://example.test/doc)\n\nready");
    const link = screen.getByRole("link", { name: "docs" });
    expect(link).toHaveAttribute("href", "https://example.test/doc");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("forces the safe target even when the raw html link asks for another", async () => {
    await renderMarkdown('<a href="https://example.test/raw" target="_self" rel="opener">raw</a>\n\nready');
    const link = screen.getByRole("link", { name: "raw" });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });
});

describe("[TacoMarkDown] sanitising of raw html", () => {
  it("keeps allowed raw html", async () => {
    await renderMarkdown("<b>bold</b> and <em>slanted</em>\n\nready");
    expect(screen.getByText("bold").tagName.toLowerCase()).toBe("b");
    expect(screen.getByText("slanted").tagName.toLowerCase()).toBe("em");
  });

  it("keeps style and class attributes, which the schema allows on every element", async () => {
    await renderMarkdown('<span style="color: red" class="note">styled</span>\n\nready');
    const span = screen.getByText("styled");
    expect(span).toHaveStyle({ color: "red" });
    expect(span).toHaveAttribute("class", "note");
  });

  it("drops script elements and their code", async () => {
    const { container } = await renderMarkdown("<script>window.__pwned = true</script>safe text\n\nready");
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).not.toContain("__pwned");
    expect(screen.getByText(/safe text/)).toBeInTheDocument();
  });

  it("drops event handler attributes", async () => {
    const { container } = await renderMarkdown('<img src="https://example.test/a.png" alt="pic" onerror="window.__pwned = true">\n\nready');
    const image = container.querySelector("img") as HTMLImageElement;
    expect(image).not.toBeNull();
    expect(image).not.toHaveAttribute("onerror");
  });

  // react-markdown's own url filter (urlTransform) is switched off here with an identity function, so only the
  // sanitiser TacoMarkDown adds can remove the url
  const keepEveryUrl = (url: string) => url;

  it.each([
    ["a markdown link", "[click](javascript:window.__pwned=true)"],
    ["a raw html link", '<a href="javascript:window.__pwned=true">click</a>'],
  ])("drops the javascript: url of %s and keeps its text", async (_name, source) => {
    render(<TacoMarkDown urlTransform={keepEveryUrl}>{`${source}\n\nready`}</TacoMarkDown>);
    await screen.findByText("ready");
    expect(screen.getByText("click")).toBeInTheDocument();
    const link = screen.queryByRole("link", { name: "click" });
    expect(link?.getAttribute("href") ?? "").not.toMatch(/^javascript:/i);
  });

  it("keeps an https url when the same filter is off", async () => {
    render(<TacoMarkDown urlTransform={keepEveryUrl}>{"[ok](https://example.test/x)\n\nready"}</TacoMarkDown>);
    await screen.findByText("ready");
    expect(screen.getByRole("link", { name: "ok" })).toHaveAttribute("href", "https://example.test/x");
  });
});

describe("[MarkdownTooltip]", () => {
  it("renders its text as markdown", async () => {
    render(<MarkdownTooltip>{"**strong** tip"}</MarkdownTooltip>);
    expect((await screen.findByText("strong")).tagName.toLowerCase()).toBe("strong");
  });
});
