import { screen, within } from "@testing-library/react";
import { stubApi } from "test/httpBoundary.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";
import { renderPage } from "test/pageHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { jsLibrarySagas } from "redux/sagas/jsLibrarySagas";
import { JSLibraryInfo, JSLibraryLabel, JSLibraryTree, JSLibraryTreeLibInfo } from "./JSLibraryTree";

const POINT_ICON = "icon-three-point.svg";
const METAS_URL = "/misc/js-library/metas";
const LODASH_URL = "https://unpkg.com/lodash@4.17.21/lodash.min.js";
const DAYJS_URL = "https://cdn.jsdelivr.net/npm/dayjs@1.11.0/dayjs.min.js";
const LODASH_META = { name: "lodash", latestVersion: "4.17.99", homepage: "https://lodash.com", description: "A utility library" };

const preloaded = (meta: Record<string, unknown>) => ({ jsLibrary: { meta } }) as any;

function lib(url: string, extra: Partial<JSLibraryTreeLibInfo> = {}): JSLibraryTreeLibInfo {
  return { url, deletable: false, ...extra };
}

describe("[JSLibraryTree]", () => {
  beforeEach(() => stubMatchMedia(false));

  it("labels each library with its name and the latest version of its meta", () => {
    renderPage(<JSLibraryTree mode="column" libs={[lib(LODASH_URL)]} onDelete={jest.fn()} />, {
      preloadedState: preloaded({ lodash: LODASH_META }),
    });
    expect(screen.getByText("lodash")).toBeInTheDocument();
    expect(screen.getByText("4.17.99")).toBeInTheDocument();
  });

  it("shows the description and the export name of an expanded library", async () => {
    renderPage(<JSLibraryTree mode="row" libs={[lib(LODASH_URL, { exportedAs: "_" })]} onDelete={jest.fn()} />, {
      preloadedState: preloaded({ lodash: LODASH_META }),
    });
    await setupUser().click(screen.getByText("lodash"));
    expect(await screen.findByText("A utility library")).toBeInTheDocument();
    expect(screen.getByText("Exported As")).toBeInTheDocument();
    expect(screen.getByText("_")).toBeInTheDocument();
  });

  it("falls back to the url as the description when the meta has none", async () => {
    renderPage(<JSLibraryTree mode="column" libs={[lib(LODASH_URL)]} onDelete={jest.fn()} />, {
      preloadedState: preloaded({ lodash: { name: "lodash", latestVersion: "1.0.0" } }),
    });
    await setupUser().click(screen.getByText("lodash"));
    expect(await screen.findByText(LODASH_URL)).toBeInTheDocument();
  });

  it("loads the metas of the libraries it does not know yet and shows them", async () => {
    const http = stubApi({ get: { [METAS_URL]: { success: true, data: [{ name: "dayjs", latestVersion: "9.9.9" }] } } });
    renderPage(
      <JSLibraryTree mode="column" libs={[lib(LODASH_URL), lib(DAYJS_URL)]} onDelete={jest.fn()} />,
      { preloadedState: preloaded({ lodash: LODASH_META }), sagas: [jsLibrarySagas] }
    );
    expect(await screen.findByText("9.9.9")).toBeInTheDocument();
    expect(http.callsTo("get", METAS_URL)).toHaveLength(1);
    expect(http.callsTo("get", METAS_URL)[0].params).toEqual({ name: "dayjs" });
  });

  it("requests nothing when every meta is known", () => {
    const http = stubApi();
    renderPage(<JSLibraryTree mode="column" libs={[lib(LODASH_URL)]} onDelete={jest.fn()} />, {
      preloadedState: preloaded({ lodash: LODASH_META }),
      sagas: [jsLibrarySagas],
    });
    expect(http.calls()).toEqual([]);
  });

  it("offers the documentation of a library that has a homepage and opens it in a new tab", async () => {
    const open = jest.spyOn(window, "open").mockImplementation(() => null);
    registerRestorer(() => open.mockRestore());
    const user = setupUser();
    renderPage(<JSLibraryTree mode="column" libs={[lib(LODASH_URL)]} onDelete={jest.fn()} />, {
      preloadedState: preloaded({ lodash: LODASH_META }),
    });
    await user.click(screen.getByText(POINT_ICON));
    await user.click(await screen.findByText("Document"));
    expect(open).toHaveBeenCalledWith("https://lodash.com", "_blank");
    expect(screen.queryByText("Delete")).not.toBeInTheDocument();
  });

  it("reports the index of the library whose delete entry was chosen", async () => {
    const onDelete = jest.fn();
    const user = setupUser();
    renderPage(
      <JSLibraryTree mode="column" libs={[lib(DAYJS_URL), lib(LODASH_URL, { deletable: true })]} onDelete={onDelete} />,
      { preloadedState: preloaded({ lodash: LODASH_META, dayjs: { name: "dayjs", latestVersion: "1" } }) }
    );
    // only the second library has a menu: no homepage on the first and not deletable
    const icons = screen.getAllByText(POINT_ICON);
    expect(icons).toHaveLength(1);
    await user.click(icons[0]);
    await user.click(await screen.findByText("Delete"));
    expect(onDelete).toHaveBeenCalledWith(1);
  });

  it("shows no menu for a library with neither homepage nor delete right", () => {
    renderPage(<JSLibraryTree mode="column" libs={[lib(DAYJS_URL)]} onDelete={jest.fn()} />, {
      preloadedState: preloaded({ dayjs: { name: "dayjs", latestVersion: "1" } }),
    });
    expect(screen.queryByText(POINT_ICON)).not.toBeInTheDocument();
  });
});

describe("[JSLibraryInfo]", () => {
  it("shows nothing but the wrapper without export name and description", () => {
    const { container } = renderPage(<JSLibraryInfo />);
    expect(container.firstElementChild).toBeEmptyDOMElement();
  });

  it("ignores an empty export name", () => {
    renderPage(<JSLibraryInfo exportedAs="" description="d" />);
    expect(screen.queryByText("Exported As")).not.toBeInTheDocument();
    expect(screen.getByText("d")).toBeInTheDocument();
  });
});

describe("[JSLibraryLabel]", () => {
  it("shows name and version", () => {
    const { container } = renderPage(<JSLibraryLabel name="lodash" version="1.2.3" />);
    expect(within(container).getByText("lodash")).toBeInTheDocument();
    expect(within(container).getByText("1.2.3")).toBeInTheDocument();
  });
});
