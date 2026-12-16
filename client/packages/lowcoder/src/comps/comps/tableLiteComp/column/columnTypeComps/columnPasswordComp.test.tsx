import { render, screen } from "@testing-library/react";
import React from "react";
import { MemoryRouter } from "react-router-dom";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { cellParamsOf, displayValueOf, mountColumn, renderCell } from "../../tableLite.test.helpers";
import { ColumnPasswordComp } from "./columnPasswordComp";

const MASK_CHAR = "•";
const MAX_MASK = 12;
const passwordColumn = () => mountColumn({ compType: "password", comp: { text: "{{currentCell}}" } });
const toggle = () => screen.getByRole("button");

describe("password column view", () => {
  it("shows the secret as bullets, one per character", () => {
    expect(renderCell(passwordColumn(), cellParamsOf("abcd")).container.textContent).toBe(MASK_CHAR.repeat(4));
  });

  it("shows at most twelve bullets and an ellipsis for a longer secret", () => {
    const secret = "x".repeat(30);
    expect(renderCell(passwordColumn(), cellParamsOf(secret)).container.textContent).toBe(`${MASK_CHAR.repeat(MAX_MASK)}…`);
  });

  it("a secret of exactly twelve characters has no ellipsis", () => {
    expect(renderCell(passwordColumn(), cellParamsOf("x".repeat(MAX_MASK))).container.textContent).toBe(MASK_CHAR.repeat(MAX_MASK));
  });

  it("an empty or missing secret draws an empty cell without a toggle", () => {
    const empty = renderCell(passwordColumn(), cellParamsOf(""));
    expect(empty.container.textContent).toBe("");
    expect(empty.container.querySelector("button")).toBeNull();
  });

  it("a number is a secret too", () => {
    expect(renderCell(passwordColumn(), cellParamsOf(1234)).container.textContent).toBe(MASK_CHAR.repeat(4));
  });

  it("the eye button shows the secret and hides it again", async () => {
    const user = setupUser();
    const { container } = renderCell(passwordColumn(), cellParamsOf("hunter2"));
    expect(toggle()).toHaveAccessibleName("Show password");
    await user.click(toggle());
    expect(container.textContent).toBe("hunter2");
    expect(toggle()).toHaveAccessibleName("Hide password");
    await user.click(toggle());
    expect(container.textContent).toBe(MASK_CHAR.repeat(7));
  });

  it("showing the secret does not select the row or reach the cell", async () => {
    const user = setupUser();
    const onCellClick = jest.fn();
    renderCell(passwordColumn(), cellParamsOf("abc"));
    // the table listens for clicks above the cell: the click of the eye must stop before it
    document.body.addEventListener("click", onCellClick);
    try {
      await user.click(toggle());
      expect(onCellClick).not.toHaveBeenCalled();
    } finally {
      document.body.removeEventListener("click", onCellClick);
    }
  });

  describe("a shown secret", () => {
    /** One mounted cell whose value and cell index can change between renders, as a table reuses a cell for another row. */
    function renderChanging(value: string, cellIndex: string) {
      const mounted = passwordColumn();
      // one component type for every render, so that a rerender updates the cell instead of mounting it again
      function Host({ v, index }: { v: string; index: string }) {
        return <>{mounted.rowComp(cellParamsOf(v), "0").getView().view({ cellIndex: index } as any) as React.ReactNode}</>;
      }
      const tree = (v: string, index: string) => (
        <MemoryRouter>
          <Host v={v} index={index} />
        </MemoryRouter>
      );
      const view = render(tree(value, cellIndex));
      return { container: view.container, change: (v: string, index: string) => view.rerender(tree(v, index)) };
    }

    it("stays shown while the same cell is drawn again", async () => {
      const user = setupUser();
      const cell = renderChanging("hunter2", "value-0");
      await user.click(toggle());
      cell.change("hunter2", "value-0");
      expect(cell.container.textContent).toBe("hunter2");
    });

    it("is hidden again when the cell is reused for another row", async () => {
      const user = setupUser();
      const cell = renderChanging("hunter2", "value-0");
      await user.click(toggle());
      expect(cell.container.textContent).toBe("hunter2");
      cell.change("hunter2", "value-1");
      expect(cell.container.textContent).toBe(MASK_CHAR.repeat(7));
    });

    it("is hidden again when the value of the cell changes", async () => {
      const user = setupUser();
      const cell = renderChanging("hunter2", "value-0");
      await user.click(toggle());
      cell.change("swordfish", "value-0");
      expect(cell.container.textContent).toBe(MASK_CHAR.repeat(9));
    });
  });

  it("the display value is masked, not the secret", () => {
    expect(displayValueOf(passwordColumn(), cellParamsOf("hunter2"))).toBe(MASK_CHAR.repeat(7));
    expect(displayValueOf(passwordColumn(), cellParamsOf("x".repeat(20)))).toBe(`${MASK_CHAR.repeat(MAX_MASK)}…`);
    expect(displayValueOf(passwordColumn(), cellParamsOf(""))).toBe("");
  });
});

describe("password column property view", () => {
  it("offers the value", async () => {
    await renderPropertyView(ColumnPasswordComp, { text: "a" });
    expect(screen.getAllByText("Value").length).toBeGreaterThan(0);
  });
});
