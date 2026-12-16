import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QUICK_GRAPHQL_ID, JS_CODE_ID, QUICK_REST_API_ID, QUICK_SSE_HTTP_API_ID } from "constants/datasourceConstants";
import { PUBLIC_APP_ID } from "@lowcoder-ee/constants/publicApp";
import { BottomResTypeEnum } from "types/bottomRes";
import { stubElementSizes, stubMatchMedia } from "test/browser.test.helpers";
import { renderPage } from "test/pageHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { ResCreatePanel } from "./ResCreatePanel";

const MYSQL = { id: "ds-1", name: "Orders DB", type: "mysql" } as any;
const PG = { id: "ds-2", name: "Reports DB", type: "postgres" } as any;
const CURL = `curl -X GET https://api.example.com/items`;

type PanelProps = Partial<Parameters<typeof ResCreatePanel>[0]>;

function mount(props: PanelProps = {}, state: any = {}, width = 640) {
  stubElementSizes(width);
  stubMatchMedia(false);
  const onSelect = jest.fn();
  const onClose = jest.fn();
  const rendered = renderPage(
    <ResCreatePanel recentlyUsed={[]} datasource={[]} onSelect={onSelect} onClose={onClose} {...props} />,
    { preloadedState: state }
  );
  return { onSelect, onClose, user: setupUser(), ...rendered };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
/** The button whose label (the text after its icon) is exactly `label`; "Stream Query" must not match "SSE HTTP Stream Query". */
const labelled = (label: string) => {
  const found = screen.getAllByRole("button").filter((b) => (b.textContent ?? "").replace(/^(\S*\.svg)+/, "") === label);
  if (found.length !== 1) throw new Error(`${found.length} buttons labelled ${label}`);
  return found[0];
};
const asDeveloper = { ui: { users: { user: { orgDev: true } } } };

const TWO_MOUNTS_TIMEOUT_MS = 20000;

describe("[ResCreatePanel]", () => {
  it("lists the quick query kinds with their own label", () => {
    mount();
    ["REST Query", "Stream Query", "SSE HTTP Stream Query", "Local SQL Query", "GraphQL Query"].forEach((label) =>
      expect(labelled(label)).toBeInTheDocument()
    );
    expect(screen.getByText("Qick Data Queries (without prepared Query or Data Source)")).toBeInTheDocument();
  });

  it.each([
    ["REST Query", BottomResTypeEnum.Query, { compType: "restApi", dataSourceId: QUICK_REST_API_ID }],
    ["Stream Query", BottomResTypeEnum.Query, { compType: "streamApi" }],
    ["SSE HTTP Stream Query", BottomResTypeEnum.Query, { compType: "sseHttpApi", dataSourceId: QUICK_SSE_HTTP_API_ID }],
    ["Local SQL Query", BottomResTypeEnum.Query, { compType: "alasql" }],
    ["GraphQL Query", BottomResTypeEnum.Query, { compType: "graphql", dataSourceId: QUICK_GRAPHQL_ID }],
    ["Run JavaScript Code", BottomResTypeEnum.Query, { compType: "js", dataSourceId: JS_CODE_ID }],
    ["Prepared Data Query", BottomResTypeEnum.Query, { compType: "libraryQuery" }],
    ["Temporary State", BottomResTypeEnum.TempState, undefined],
    ["Transformer", BottomResTypeEnum.Transformer, undefined],
    ["Data Responder", BottomResTypeEnum.DateResponder, undefined],
  ])("reports %s with its type and extra info", async (label, type, extra) => {
    const { onSelect, user } = mount();
    await user.click(labelled(label));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(type, extra);
  });

  it("creates a folder with a fresh id on every click", async () => {
    const { onSelect, user } = mount();
    await user.click(button(/Folder$/));
    await user.click(button(/Folder$/));
    const ids = onSelect.mock.calls.map(([type, extra]) => {
      expect(type).toBe(BottomResTypeEnum.Folder);
      return extra.id;
    });
    expect(ids[0]).toEqual(expect.any(String));
    expect(ids[0]).not.toEqual(ids[1]);
  });

  it("reports a datasource with its type and id", async () => {
    const { onSelect, user } = mount({ datasource: [MYSQL, PG] });
    await user.click(button(/Reports DB/));
    expect(onSelect).toHaveBeenCalledWith(BottomResTypeEnum.Query, { compType: "postgres", dataSourceId: "ds-2" });
    expect(button(/Orders DB/)).toBeInTheDocument();
  });

  it("shows each recently used entry once and in order, with the folder button after them", () => {
    const { container } = mount({
      recentlyUsed: ["js", "js", BottomResTypeEnum.Transformer, MYSQL],
    });
    const recent = container.querySelector(".section") as HTMLElement;
    expect(within(recent).getAllByRole("button").map((b) => b.textContent)).toEqual([
      expect.stringContaining("Run JavaScript Code"),
      expect.stringContaining("Transformer"),
      expect.stringContaining("Orders DB"),
      expect.stringContaining("Folder"),
    ]);
  });

  it("limits the recently used entries to what fits the width", async () => {
    const entries = ["js", "libraryQuery", BottomResTypeEnum.TempState, BottomResTypeEnum.Transformer, MYSQL] as any;
    const recentButtons = (container: HTMLElement) =>
      within(container.querySelector(".section") as HTMLElement).getAllByRole("button");
    const narrow = mount({ recentlyUsed: entries }, {}, 400);
    // (400 + 8) / (184 + 8) -> 2 entries and the folder button; the observer reports the width after the first render
    await waitFor(() => expect(recentButtons(narrow.container)).toHaveLength(3));
    narrow.unmount();
    const wide = mount({ recentlyUsed: entries }, {}, 1000);
    // (1000 + 8) / 192 -> 5 entries and the folder button
    await waitFor(() => expect(recentButtons(wide.container)).toHaveLength(6));
  });

  it("closes through the close icon", async () => {
    const { onClose, user } = mount();
    await user.click(screen.getByText("icon-close.svg"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("offers the code section in the editor and hides it in the query library", () => {
    const editor = mount({ placement: "editor" });
    expect(screen.getAllByRole("button", { name: /Run JavaScript Code/ })).toHaveLength(1);
    expect(screen.getByRole("button", { name: /Temporary State/ })).toBeInTheDocument();
    editor.unmount();

    mount({ placement: "queryLibrary" });
    expect(screen.getAllByRole("button", { name: /Run JavaScript Code/ })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /Temporary State/ })).not.toBeInTheDocument();
  });

  it("offers the import from file only in the query library with an import handler", () => {
    const withImport = mount({ placement: "queryLibrary", onImport: jest.fn() });
    expect(screen.getByText("Import from File")).toBeInTheDocument();
    withImport.unmount();

    const withoutHandler = mount({ placement: "queryLibrary" });
    expect(screen.queryByText("Import from File")).not.toBeInTheDocument();
    withoutHandler.unmount();

    mount({ placement: "editor", onImport: jest.fn() });
    expect(screen.queryByText("Import from File")).not.toBeInTheDocument();
  });

  it("hands the chosen json file to the import handler", async () => {
    const onImport = jest.fn();
    const { container, user } = mount({ placement: "queryLibrary", onImport });
    const file = new File(['{"queries":[]}'], "queries.json", { type: "application/json" });
    await user.upload(container.querySelector('input[type="file"]') as HTMLInputElement, file);
    await waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
    expect(onImport.mock.calls[0][0].file).toBe(file);
  });

  it("shows the prepared query button except in the public application", () => {
    const normal = mount();
    expect(screen.getByRole("button", { name: /Prepared Data Query/ })).toBeInTheDocument();
    normal.unmount();

    mount({}, { ui: { application: { currentApplication: { applicationId: PUBLIC_APP_ID } } } });
    expect(screen.queryByRole("button", { name: /Prepared Data Query/ })).not.toBeInTheDocument();
    // two full mounts of the panel: 2 s alone, over 5 s once under a loaded full run
  }, TWO_MOUNTS_TIMEOUT_MS);

  it("offers a new datasource to developers and in the public application only", () => {
    const plain = mount();
    expect(screen.queryByRole("button", { name: /New Data Source/ })).not.toBeInTheDocument();
    plain.unmount();

    const developer = mount({}, asDeveloper);
    expect(screen.getByRole("button", { name: /New Data Source/ })).toBeInTheDocument();
    developer.unmount();

    mount({}, { ui: { application: { currentApplication: { applicationId: PUBLIC_APP_ID } } } });
    expect(screen.getByRole("button", { name: /New Data Source/ })).toBeInTheDocument();
  });

  it("opens the datasource dialog from the new datasource button and closes it again", async () => {
    const { user } = mount({}, asDeveloper);
    expect(document.querySelector(".ant-modal")).not.toBeInTheDocument();
    await user.click(button(/New Data Source/));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    await user.click(within(screen.getByRole("dialog")).getByText("icon-close.svg"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("imports a pasted cURL command as a REST query with the parsed request", async () => {
    const { onSelect, user } = mount();
    await user.click(button(/Import from cURL/));
    await user.click(await screen.findByPlaceholderText(/curl -X GET/));
    await user.paste(CURL);
    await user.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(1));
    const [type, extra] = onSelect.mock.calls[0];
    expect(type).toBe(BottomResTypeEnum.Query);
    expect(extra).toMatchObject({ compType: "restApi", dataSourceId: QUICK_REST_API_ID });
    expect(extra.curlData).toMatchObject({ url: "https://api.example.com/items", method: "GET" });
  });

  it("puts a shadow under the title once the content is scrolled and removes it at the top", () => {
    jest.useFakeTimers();
    try {
      const { container } = mount();
      const title = container.querySelector(".title-text")!.parentElement as HTMLElement;
      const atTop = title.className;
      const scroller = container.querySelector(".simplebar-content-wrapper") as HTMLElement;

      scroller.scrollTop = 40;
      fireEvent.scroll(scroller);
      const scrolled = title.className;
      expect(scrolled).not.toEqual(atTop);

      // the handler is throttled to 100 ms: after that a scroll back to the top is taken into account
      act(() => {
        jest.advanceTimersByTime(150);
      });
      scroller.scrollTop = 0;
      fireEvent.scroll(scroller);
      expect(title.className).toEqual(atTop);
    } finally {
      jest.useRealTimers();
    }
  });
});
