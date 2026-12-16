import { render, screen } from "@testing-library/react";
import { ContainerPlaceholder, HintPlaceHolder } from "lowcoder-design/src/components/container";

describe("[ContainerPlaceholder]", () => {
  it("shows the drag hint with its icon", () => {
    render(<ContainerPlaceholder>drop here</ContainerPlaceholder>);
    expect(screen.getByText("drop here")).toBeInTheDocument();
    expect(screen.getByText("icon-container-drag.svg")).toBeInTheDocument();
  });

  it("HintPlaceHolder carries the translated hint", () => {
    render(HintPlaceHolder);
    expect(screen.getByText("Drag components from the right panel")).toBeInTheDocument();
  });
});
