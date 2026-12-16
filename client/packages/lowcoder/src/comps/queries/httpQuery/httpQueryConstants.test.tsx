import "@testing-library/jest-dom";
import { screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { findCodeEditors, renderControl } from "test/controls/controls.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
// loaded first, as the application does: the comp modules import each other in a cycle
import "../queryComp";
import { HttpQuery } from "./httpQuery";
import { HttpHeaderPropertyView, HttpParametersPropertyView, HttpPathPropertyView } from "./httpQueryConstants";

const COLD_RENDER_TIMEOUT_MS = 20000;
const DATASOURCE_ID = "ds-http";
const BASE_URL = "https://base.example.test";
const PLACEHOLDER_WITH_BASE = "/v1/test";
const PLACEHOLDER_WITHOUT_BASE = "https://example.com/v1/test";

function renderPath(options: { config?: unknown; datasourceId?: string; urlPlaceholder?: string }) {
  const { store } = createTestStore({
    preloadedState: {
      entities: {
        datasource: {
          data: options.config === undefined ? [] : [{ edit: true, datasource: { id: DATASOURCE_ID, name: "api", type: "restApi", creationSource: 0, datasourceConfig: options.config } }],
        },
      },
    } as any,
  });
  return renderControl(
    HttpQuery,
    { httpMethod: "GET", path: "" },
    (comp) => <HttpPathPropertyView comp={comp} datasourceId={options.datasourceId ?? DATASOURCE_ID} urlPlaceholder={options.urlPlaceholder} />,
    { wrap: (tree) => <Provider store={store}>{tree}</Provider> }
  );
}

const placeholderOf = async () => {
  await findCodeEditors(1);
  await waitFor(() => expect(document.querySelector(".cm-placeholder")).not.toBeNull());
  return document.querySelector(".cm-placeholder")!.textContent;
};

describe("the URL row of an HTTP-based query", () => {
  test(
    "a data source with a base URL shows it in front of the path, and the path suggests a relative one",
    async () => {
      renderPath({ config: { url: BASE_URL } });

      expect(await screen.findByText(BASE_URL)).toBeInTheDocument();
      expect(await placeholderOf()).toBe(PLACEHOLDER_WITH_BASE);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "without a base URL the path suggests a full URL and nothing is shown in front of it",
    async () => {
      renderPath({ config: {} });

      expect(await placeholderOf()).toBe(PLACEHOLDER_WITHOUT_BASE);
      expect(screen.queryByText(BASE_URL)).not.toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "a data source the list does not hold (a quick query) is like one without a base URL",
    async () => {
      renderPath({ datasourceId: "#QUICK_REST_API" });

      expect(await placeholderOf()).toBe(PLACEHOLDER_WITHOUT_BASE);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "a placeholder the caller gives wins over both",
    async () => {
      renderPath({ config: { url: BASE_URL }, urlPlaceholder: "wss://own.example.test" });

      expect(await placeholderOf()).toBe("wss://own.example.test");
    },
    COLD_RENDER_TIMEOUT_MS
  );
});

describe("the headers and parameters rows", () => {
  test(
    "each is labelled and holds the list of its own control",
    async () => {
      const { store } = createTestStore();
      renderControl(
        HttpQuery,
        { httpMethod: "GET", path: "", headers: [{ key: "X-Only-Header", value: "h" }], params: [{ key: "only_param", value: "p" }] },
        (comp) => (
          <>
            <HttpHeaderPropertyView comp={comp} />
            <HttpParametersPropertyView comp={comp} />
          </>
        ),
        { wrap: (tree) => <Provider store={store}>{tree}</Provider> }
      );

      expect(screen.getByText("Headers")).toBeInTheDocument();
      expect(screen.getByText("Parameters")).toBeInTheDocument();
      await findCodeEditors(4);
      expect(document.body.textContent).toContain("X-Only-Header");
      expect(document.body.textContent).toContain("only_param");
    },
    COLD_RENDER_TIMEOUT_MS
  );
});
