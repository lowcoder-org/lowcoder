import "@testing-library/jest-dom";
import { screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { evalAndReduce } from "comps/utils";
import { findCodeEditors, renderControl } from "test/controls/controls.test.helpers";
import { setupUser } from "test/user.test.helpers";
// loaded first, as the application does: the comp modules import each other in a cycle
import "./queryComp";
import { InputSort } from "./inputSort";

const COLD_RENDER_TIMEOUT_MS = 20000;

describe("the sort rules of a query", () => {
  test("start with one empty rule", () => {
    const comp = new InputSort({ dispatch: () => undefined } as any);

    expect(comp.toJsonValue()).toEqual([{ field: "", order: "ASC" }]);
  });

  test("give the values of the expressions of every field to the run", () => {
    const comp = evalAndReduce(
      new InputSort({ dispatch: () => undefined, value: [{ field: "{{ a }}", order: "ASC" }, { field: "name {{ b }}", order: "DESC" }] } as any)
    );

    expect(Object.keys(comp.getView()).map((key) => key.trim())).toEqual(["a", "b"]);
  });

  test(
    "are edited in a list: labelled, one more rule is added, a rule can be taken away, and the order is chosen",
    async () => {
      const user = setupUser();
      const { comp } = renderControl(InputSort, [{ field: "name", order: "ASC" }], (c) => c.getPropertyView(), { compName: "sheet1" });
      await findCodeEditors(1);
      expect(screen.getByText(trans("googleSheets.sort"))).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /Add$/ }));
      await waitFor(() => expect(comp().toJsonValue()).toHaveLength(2));

      await user.click(screen.getAllByText("ASC", { selector: ".ant-select-selection-item *, .ant-select-selection-item" })[0].closest(".ant-select-selector") as HTMLElement);
      await user.click(
        await waitFor(() => {
          const option = Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option")).find((o) => o.textContent === trans("googleSheets.DESC"));
          if (!option) {
            throw new Error("no DESC option");
          }
          return option;
        })
      );
      await waitFor(() => expect((comp().toJsonValue() as { order: string }[])[0].order).toBe("DESC"));

      // each rule has a bin icon; deleting the first leaves the rule that was added
      await user.click(screen.getAllByText("icon-recycle-bin.svg")[0]);
      await waitFor(() => expect(comp().toJsonValue()).toHaveLength(1));
      expect((comp().toJsonValue() as { field: string }[])[0].field).toBe("");
    },
    COLD_RENDER_TIMEOUT_MS
  );
});
