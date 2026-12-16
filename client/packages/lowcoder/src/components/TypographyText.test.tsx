import { fireEvent, render, screen } from "@testing-library/react";
import { TypographyText } from "./TypographyText";

describe("[TypographyText]", () => {
  it("shows the value and uses it as the title", () => {
    render(<TypographyText value="Query 1" />);
    expect(screen.getByTitle("Query 1")).toHaveTextContent("Query 1");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("shows an editor with the value while editing and reports the committed text", () => {
    const onChange = jest.fn();
    render(<TypographyText value="Query 1" editing onChange={onChange} />);
    const editor = screen.getByRole("textbox");
    expect(editor).toHaveValue("Query 1");

    fireEvent.change(editor, { target: { value: "Query 2" } });
    fireEvent.keyDown(editor, { key: "Enter", keyCode: 13 });
    fireEvent.keyUp(editor, { key: "Enter", keyCode: 13 });
    expect(onChange).toHaveBeenCalledWith("Query 2");
  });
});
