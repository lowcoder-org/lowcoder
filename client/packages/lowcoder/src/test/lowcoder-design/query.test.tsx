import { render, screen } from "@testing-library/react";
import {
  QueryAlert,
  QueryConfigItemWrapper,
  QueryConfigLabel,
  QueryConfigWrapper,
  QueryTutorialButton,
} from "lowcoder-design/src/components/query";
import { setupUser } from "test/user.test.helpers";

const HREF = "https://docs.example.test/page";

describe("[query] helpers", () => {
  it("QueryAlert shows an error alert with an icon by default and lets props override", () => {
    const { rerender } = render(<QueryAlert message="query failed" />);
    expect(document.querySelector(".ant-alert-error")).not.toBeNull();
    expect(document.querySelector(".ant-alert-icon")).not.toBeNull();
    expect(screen.getByText("query failed")).toBeInTheDocument();
    rerender(<QueryAlert message="all good" type="success" showIcon={false} />);
    expect(document.querySelector(".ant-alert-success")).not.toBeNull();
    expect(document.querySelector(".ant-alert-icon")).toBeNull();
  });

  it("QueryConfigLabel shows its text with the fixed 32px height and the tooltip on hover", async () => {
    const user = setupUser();
    render(<QueryConfigLabel tooltip="what this is">Timeout</QueryConfigLabel>);
    expect(screen.getByText("Timeout").parentElement).toHaveStyle({ height: "32px", lineHeight: "32px" });
    await user.hover(screen.getByText("Timeout"));
    expect(await screen.findByText("what this is")).toBeInTheDocument();
  });

  it("QueryConfigLabel uses the given label height", () => {
    render(<QueryConfigLabel labelHeight={50}>Timeout</QueryConfigLabel>);
    expect(screen.getByText("Timeout").parentElement).toHaveStyle({ height: "50px" });
  });

  it.each(["dropdownRight", "begin"] as const)("QueryTutorialButton with url shows a doc link (%s)", (styleName) => {
    render(<QueryTutorialButton label="Tutorial" url={HREF} styleName={styleName} />);
    expect(screen.getByRole("link", { name: /Tutorial/ })).toHaveAttribute("href", HREF);
  });

  it("QueryTutorialButton without url renders nothing", () => {
    const { container } = render(<QueryTutorialButton label="Tutorial" styleName="begin" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("QueryConfigWrapper is full width unless given a width", () => {
    const { rerender } = render(<QueryConfigWrapper data-testid="wrapper">content</QueryConfigWrapper>);
    expect(screen.getByTestId("wrapper")).toHaveStyle({ width: "100%" });
    rerender(
      <QueryConfigWrapper data-testid="wrapper" $width="240px">
        content
      </QueryConfigWrapper>
    );
    expect(screen.getByTestId("wrapper")).toHaveStyle({ width: "240px" });
  });

  it("QueryConfigItemWrapper lays its content out in a row only for direction row", () => {
    const { rerender } = render(
      <QueryConfigItemWrapper data-testid="item" direction="row">
        content
      </QueryConfigItemWrapper>
    );
    expect(screen.getByTestId("item")).toHaveStyle({ display: "flex", alignItems: "center" });
    rerender(
      <QueryConfigItemWrapper data-testid="item" direction="column">
        content
      </QueryConfigItemWrapper>
    );
    expect(screen.getByTestId("item")).not.toHaveStyle({ display: "flex" });
  });
});
