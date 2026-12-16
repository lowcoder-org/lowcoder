import { renderHook } from "@testing-library/react";
import { useContext } from "react";
import { TableRowContext } from "./tableContext";

describe("TableRowContext", () => {
  it("describes a row that is neither hovered nor selected when no provider is above it", () => {
    expect(renderHook(() => useContext(TableRowContext)).result.current).toEqual({ hover: false, selected: false });
  });
});
