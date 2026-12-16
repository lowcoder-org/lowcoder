import "@testing-library/jest-dom";
import { act, render, screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { mountAppRoot } from "test/compHarness.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { silenceConsole } from "test/queries/queries.test.helpers";
import { JSONValue } from "util/jsonTypes";
// loaded first, as the application does: the comp modules import each other in a cycle
import "../queryComp";
import { ComponentUsagePanel, QueryUsagePropertyView } from "./queryPropertyView";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn(), success: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const LOG = "[queryPropertyView.usage]";
const COLD_RENDER_TIMEOUT_MS = 20000;
/** The panel looks for the usages after this delay (queryPropertyView.tsx, `buildUsageDataset`). */
const USAGE_SEARCH_DELAY_MS = 2000;
const QUERY_NAME = "q1";

const item = (name: string, compType: string, comp: Record<string, unknown>) => ({ compType, name, comp });
const appDsl = (items: Record<string, unknown>) => ({
  ui: {
    items,
    layout: Object.fromEntries(Object.keys(items).map((key, index) => [key, { i: key, x: 0, y: index * 5, w: 6, h: 5 }])),
  },
  hooks: [],
  queries: [{ id: "id-q1", name: QUERY_NAME, compType: "js", comp: { script: "return 1" }, triggerType: "manual" }],
});

async function renderUsage(items: Record<string, unknown>) {
  silenceConsole("log");
  jest.useFakeTimers();
  registerRestorer(() => jest.useRealTimers());
  const app = await mountAppRoot(appDsl(items) as unknown as JSONValue);
  const { store } = createTestStore();
  const query = () => app.root().children.queries.getView()[0];
  render(app.wrap(() => <QueryUsagePropertyView comp={query() as any} />, store));
  const user = setupUser({ fakeTimers: true });
  return { app, user, search: () => act(() => void jest.advanceTimersByTime(USAGE_SEARCH_DELAY_MS)) };
}

describe("the components that use a query", () => {
  test(
    "lists, after the search delay, the components that name the query in an expression, and no other",
    async () => {
      const { search } = await renderUsage({
        a: item("button1", "button", { text: "{{q1.data}}" }),
        b: item("button2", "button", { text: "{{ !q1.isFetching }}" }),
        c: item("button3", "button", { text: "{{q10.data}}" }),
        d: item("button4", "button", { text: "plain text" }),
      });
      expect(screen.queryByText(trans("query.componentsUsingQueryTitle"))).not.toBeInTheDocument();

      search();

      expect(await screen.findByText(trans("query.componentsUsingQueryTitle"))).toBeInTheDocument();
      const names = ["button1", "button2"];
      for (const name of names) {
        expect(screen.getByText(name)).toBeInTheDocument();
      }
      expect(screen.queryByText("button3")).not.toBeInTheDocument();
      expect(screen.queryByText("button4")).not.toBeInTheDocument();
      console.log(LOG, "components listed", names.filter((name) => screen.queryByText(name)));
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "a property that is exactly the query's name counts as a use",
    async () => {
      const { search } = await renderUsage({ a: item("button1", "button", { text: QUERY_NAME }) });

      search();

      expect(await screen.findByText("button1")).toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "shows nothing when no component uses the query",
    async () => {
      const { search } = await renderUsage({ a: item("button1", "button", { text: "static" }) });

      search();
      await act(async () => {
        await Promise.resolve();
      });

      expect(screen.queryByText(trans("query.componentsUsingQueryTitle"))).not.toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "selecting a listed component selects it in the editor",
    async () => {
      const { app, user, search } = await renderUsage({ a: item("button1", "button", { text: "{{q1.data}}" }) });
      search();

      await user.click(await screen.findByText("button1"));

      await waitFor(() => expect(Array.from(app.editorState().selectedCompNames)).toEqual(["button1"]));
    },
    COLD_RENDER_TIMEOUT_MS
  );
});

describe("the usages that are written as larger expressions", () => {
  const COMPOUND = {
    simple: item("button1", "button", { text: "{{q1.data}}" }),
    comparison: item("button5", "button", { text: `{{ ${QUERY_NAME}.data.length > 0 ? 'many' : 'none' }}` }),
    sum: item("button6", "button", { text: `{{ 1 + ${QUERY_NAME}.data }}` }),
    call: item("button7", "button", { text: `{{ ${QUERY_NAME}.data.filter((row) => row.ok).length }}` }),
  };

  /** Every `{ name, comp }` object of the saved app, so that the fixture can be checked as it is saved. */
  const savedComps = (node: unknown, found: { name: string; comp: { text?: string } }[] = []) => {
    if (node && typeof node === "object") {
      const entry = node as { name?: unknown; comp?: unknown };
      if (typeof entry.name === "string" && entry.comp && typeof entry.comp === "object") {
        found.push(entry as { name: string; comp: { text?: string } });
      }
      Object.values(node).forEach((child) => savedComps(child, found));
    }
    return found;
  };

  beforeEach(async () => {
    const { app, search } = await renderUsage(COMPOUND);
    // the fixture reached the app as written, so a missing listing below is the search's doing
    const saved = savedComps(app.root().toJsonValue());
    for (const { comp, name } of [COMPOUND.comparison, COMPOUND.sum, COMPOUND.call]) {
      expect(saved.find((entry) => entry.name === name)?.comp.text).toBe(comp.text);
    }
    search();
    await screen.findByText("button1");
  });

  test("the plain reference is listed, which is what the panel can find today", () => {
    expect(screen.getByText("button1")).toBeInTheDocument();
  });

  // COV-DEF-452: the usage search misses references inside larger expressions (plans/coverage-defects.md)
  it.failing.each([
    ["a comparison of the data", "button5"],
    ["an expression that starts with something else", "button6"],
    ["a call on the data with an arrow function", "button7"],
  ])("COV-DEF-452 lists a component whose expression uses the query in %s", (_name, componentName) => {
    // `findQueryInNestedStructure` and `collectQueryUsageDetails` (queryPropertyView.tsx:561, :605) match only `{{ q1<.path> }}`, or
    // `{{ q1<.path> ? a : b }}`, with the reference first and nothing but a ternary after it.
    expect(screen.getByText(componentName)).toBeInTheDocument();
  });
});

describe("ComponentUsagePanel", () => {
  const usage = (overrides: Record<string, unknown> = {}) => ({
    componentType: "button",
    componentName: "button1",
    path: "text",
    value: "{{q1.data}}",
    ...overrides,
  });

  test("shows each component with its name and type and reports the one that is clicked", async () => {
    const onSelect = jest.fn();
    const user = setupUser();
    render(<ComponentUsagePanel components={[usage(), usage({ componentType: "input", componentName: "input1", path: "value" })]} onSelect={onSelect} />);

    expect(screen.getByText(trans("query.componentsUsingQuery"))).toBeInTheDocument();
    await user.click(screen.getByText("input1"));

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith("input", "input1", "value");
  });

  test("cuts a name and a type longer than 100 characters", () => {
    const longName = "n".repeat(120);
    const longType = "t".repeat(130);
    render(<ComponentUsagePanel components={[usage({ componentName: longName, componentType: longType })]} onSelect={jest.fn()} />);

    expect(screen.getByText(`${"n".repeat(100)}...`)).toBeInTheDocument();
    expect(screen.getByText(`${"t".repeat(100)}...`)).toBeInTheDocument();
    expect(screen.queryByText(longName)).not.toBeInTheDocument();
  });

  test("keeps a name of exactly 100 characters whole", () => {
    const name = "n".repeat(100);
    render(<ComponentUsagePanel components={[usage({ componentName: name })]} onSelect={jest.fn()} />);

    expect(screen.getByText(name)).toBeInTheDocument();
  });
});
