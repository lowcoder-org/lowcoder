import { render, screen } from "@testing-library/react";
import { CNSiteHeader } from "constants/styleSelectors";
import { TopHeaderHeight } from "constants/style";
import { registerRestorer } from "test/teardown.test.helpers";
import Header from "./Header";

function visit(pathname: string) {
  const previous = window.location.pathname;
  window.history.pushState({}, "", pathname);
  registerRestorer(() => window.history.pushState({}, "", previous));
}

/** The css the styled header generated for itself, joined; the class names of the element select the rules. */
function rulesOf(element: HTMLElement) {
  const css = Array.from(document.querySelectorAll("style")).map((tag) => tag.textContent ?? "").join("\n");
  return element.className
    .split(" ")
    .filter(Boolean)
    .flatMap((name) => css.match(new RegExp(`\\.${name}[^{]*\\{[^}]*\\}`, "g")) ?? [])
    .join("");
}

describe("[Header]", () => {
  it("renders the start, middle and end content in this order inside a header with the site header class", () => {
    const { container } = render(
      <Header headerStart={<b>start</b>} headerMiddle={<b>middle</b>} headerEnd={<b>end</b>} />
    );
    const header = container.querySelector("header") as HTMLElement;
    expect(header).toHaveClass(CNSiteHeader);
    expect(Array.from(header.children).map((child) => child.textContent)).toEqual(["start", "middle", "end"]);
  });

  it("renders empty regions without content", () => {
    const { container } = render(<Header />);
    const header = container.querySelector("header") as HTMLElement;
    expect(header.children).toHaveLength(3);
    Array.from(header.children).forEach((region) => expect(region).toBeEmptyDOMElement());
  });

  it("applies the style it is given and the height of the top header", () => {
    const { container } = render(<Header style={{ backgroundColor: "rgb(1, 2, 3)" }} />);
    const header = container.querySelector("header") as HTMLElement;
    expect(header).toHaveStyle({ backgroundColor: "rgb(1, 2, 3)" });
    expect(rulesOf(header)).toContain(`height:${TopHeaderHeight}`);
  });

  it.each(["/app/a1/edit", "/app/a1/view", "/app/a1/preview"])("uses the narrow padding on %s", (path) => {
    visit(path);
    const { container } = render(<Header headerStart="s" />);
    expect(rulesOf(container.querySelector("header") as HTMLElement)).toContain("padding:8px 24px 8px 8px");
  });

  it("uses the wide padding elsewhere", () => {
    visit("/apps");
    const { container } = render(<Header headerStart="s" />);
    expect(rulesOf(container.querySelector("header") as HTMLElement)).toContain("padding:8px 24px;");
    expect(screen.getByText("s")).toBeInTheDocument();
  });
});
