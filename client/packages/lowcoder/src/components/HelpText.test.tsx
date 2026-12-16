import { render, screen } from "@testing-library/react";
import { HelpText } from "./HelpText";

describe("[HelpText]", () => {
  it("renders its children in a div", () => {
    render(<HelpText>how to use it</HelpText>);
    expect(screen.getByText("how to use it").tagName).toBe("DIV");
  });
});
