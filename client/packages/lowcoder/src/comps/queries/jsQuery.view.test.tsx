import "@testing-library/jest-dom";
import { screen } from "@testing-library/react";
import { evalAndReduce } from "comps/utils";
import { findCodeEditors, renderControl } from "test/controls/controls.test.helpers";
import { restoreProperty } from "test/teardown.test.helpers";
import { QUERY_EXECUTION_ERROR } from "../../constants/queryConstants";
import { QueryTutorials } from "util/tutorialUtils";
import { trans } from "i18n";
import { JSQuery } from "./jsQuery";

const LOG = "[JSQuery]";
const COLD_RENDER_TIMEOUT_MS = 20000;
const DOC_LINK_HREF = "https://docs.example.test/js-query";

function setTutorial(url: string) {
  restoreProperty(QueryTutorials, "js", Object.getOwnPropertyDescriptor(QueryTutorials, "js"));
  Object.defineProperty(QueryTutorials, "js", { configurable: true, writable: true, value: url });
}

const renderView = (compName?: string) =>
  renderControl(JSQuery, { script: "return 1" }, (comp) => comp.getPropertyView(), { compName });

describe("the property view of a JavaScript query", () => {
  test(
    "draws the script editor and the link to the documentation when there is a documentation page",
    async () => {
      setTutorial(DOC_LINK_HREF);
      renderView("js1");

      await findCodeEditors(1);
      const link = screen.getByText(trans("query.jsQueryDocLink")).closest("a");
      console.log(LOG, "documentation link", link?.getAttribute("href"));
      expect(link).toHaveAttribute("href", DOC_LINK_HREF);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "is drawn for a query without a name as well",
    async () => {
      renderView(undefined);

      expect((await findCodeEditors(1)).length).toBe(1);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "leaves the link out when there is no documentation page",
    async () => {
      setTutorial("");

      renderView("js1");

      await findCodeEditors(1);
      expect(screen.queryByText(trans("query.jsQueryDocLink"))).not.toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );
});

describe("the failure of a JavaScript query", () => {
  test("without a message in what was thrown gives an empty message", async () => {
    const comp = evalAndReduce(new JSQuery({ value: { script: "throw {}" } }));

    const result = await comp.getView()({ args: {} });

    console.log(LOG, "thrown without a message", result);
    expect(result).toEqual({ success: false, data: "", code: QUERY_EXECUTION_ERROR, message: "" });
  });
});
