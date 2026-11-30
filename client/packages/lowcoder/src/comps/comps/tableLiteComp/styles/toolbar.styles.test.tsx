import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import React from "react";
import { ToolbarIcons } from "./toolbar.styles";

/** The icon has no size of its own, so without a width it is a 0×0 box when it is the only icon of the toolbar. */
it("gives the column chooser icon a width and a pointer cursor", () => {
  render(
    <ToolbarIcons>
      <span className="column-setting" data-testid="column-setting" />
    </ToolbarIcons>
  );

  expect(screen.getByTestId("column-setting")).toHaveStyle({ width: "20px", cursor: "pointer" });
});
