import { render, screen } from "@testing-library/react";
import { DocLink, ExternalLink } from "lowcoder-design/src/components/ExternalLink";
import { setupUser } from "test/user.test.helpers";

const HREF = "https://docs.example.test/page";

describe("[DocLink]", () => {
  it("renders nothing without an href", () => {
    const { container } = render(<DocLink>docs</DocLink>);
    expect(container).toBeEmptyDOMElement();
  });

  it("opens in a new tab with a safe rel and shows the doc icon and text", () => {
    render(<DocLink href={HREF}>docs</DocLink>);
    const link = screen.getByRole("link", { name: /docs/ });
    expect(link).toHaveAttribute("href", HREF);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText("icon-tutorial.svg")).toBeInTheDocument();
  });

  it("keeps a rel the caller sets", () => {
    render(
      <DocLink href={HREF} rel="nofollow">
        docs
      </DocLink>
    );
    expect(screen.getByRole("link")).toHaveAttribute("rel", "nofollow");
  });

  it("shows the title as a tooltip on hover instead of a native title", async () => {
    const user = setupUser();
    render(
      <DocLink href={HREF} title="Read the guide">
        docs
      </DocLink>
    );
    expect(screen.getByRole("link")).not.toHaveAttribute("title");
    await user.hover(screen.getByRole("link"));
    expect(await screen.findByText("Read the guide")).toBeInTheDocument();
  });

  it("ExternalLink is a plain anchor", () => {
    render(<ExternalLink href={HREF}>plain</ExternalLink>);
    expect(screen.getByRole("link", { name: "plain" })).toHaveAttribute("href", HREF);
  });
});
