import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { default as App } from "antd/es/app";
import { useState } from "react";
import GlobalInstances from "lowcoder-design/src/components/GlobalInstances";
import { EditorContext } from "comps/editorState";
import { createEditorStore, EditorStoreProvider, useEditorStore } from "comps/editorStore";
import { GridCompOperator } from "comps/utils/gridCompOperator";
import { stubMatchMedia } from "test/browser.test.helpers";
import { mountAppRoot } from "test/compHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { CompName } from "./CompName";

const POINT_ICON = "icon-three-point.svg";
const SEARCH_ICON = "icon-SearchOutlined.svg";
const FIRST = "text1";
const SECOND = "text2";
const MODULE_APP_ID = "module-123";
const DOC_URL = "https://app.lowcoder.cloud/components/text";
const PLAYGROUND_URL = "https://app.lowcoder.cloud/playground/text/1";
const MODULE_DOC_URL = "https://docs.lowcoder.cloud/lowcoder-documentation/build-applications/create-a-new-app/modules";

const item = (id: string, name: string, y: number) => ({
  [id]: { compType: "text", comp: { text: name }, name },
});
const layout = (id: string, y: number) => ({ [id]: { i: id, x: 0, y, w: 6, h: 5 } });
const APP_DSL = {
  ui: {
    items: {
      ...item("t1", FIRST, 0),
      ...item("t2", SECOND, 5),
      m1: { compType: "module", comp: { appId: MODULE_APP_ID }, name: "module1" },
    },
    layout: { ...layout("t1", 0), ...layout("t2", 5), ...layout("m1", 10) },
  },
  hooks: [],
};

function Host(props: { width?: number; withSearch?: boolean }) {
  const names = useEditorStore((state) => state.selectedCompNames);
  const [searchText, setSearchText] = useState("");
  const name = Array.from(names)[0];
  return name ? (
    <>
      <CompName
        name={name}
        width={props.width}
        search={props.withSearch ? { searchText, setSearchText } : undefined}
      />
      <output data-testid="search-text">{searchText}</output>
    </>
  ) : (
    <span>nothing selected</span>
  );
}

async function setup(selected: string | null = FIRST, hostProps: { width?: number; withSearch?: boolean } = {}) {
  stubMatchMedia(false);
  const app = await mountAppRoot(APP_DSL);
  app.render({
    views: () => (
      <App>
        <GlobalInstances />
        <Host {...hostProps} />
      </App>
    ),
  });
  if (selected) {
    act(() => {
      app.editorState().setSelectedCompNames(new Set([selected]));
    });
  }
  return { app, user: setupUser() };
}

const compNames = (app: Awaited<ReturnType<typeof setup>>["app"]) =>
  Object.values(app.root().children.ui.getAllCompItems()).map((i: any) => i.children.name.getView());

async function openMenu(user: ReturnType<typeof setupUser>) {
  await user.click(screen.getByText(POINT_ICON));
}

describe("[CompName]", () => {
  it("shows the name of the selected component", async () => {
    await setup();
    expect(screen.getByText(FIRST)).toBeInTheDocument();
  });

  it("renames the component on enter and keeps it selected under the new name", async () => {
    const { app, user } = await setup();
    await user.click(screen.getByText(FIRST));
    const input = screen.getByDisplayValue(FIRST);
    fireEvent.change(input, { target: { value: "renamed1" } });
    await user.type(input, "{Enter}");
    await waitFor(() => expect(compNames(app)).toContain("renamed1"));
    expect(compNames(app)).not.toContain(FIRST);
    expect(Array.from(app.editorState().selectedCompNames)).toEqual(["renamed1"]);
    expect(await screen.findByText("renamed1")).toBeInTheDocument();
  });

  it("does not rename to a name that already exists and shows why while editing", async () => {
    const { app, user } = await setup();
    await user.click(screen.getByText(FIRST));
    const input = screen.getByDisplayValue(FIRST);
    fireEvent.change(input, { target: { value: SECOND } });
    expect(await screen.findByText(`Name ${SECOND} Already Exists`)).toBeInTheDocument();
    expect(screen.getByText("Error")).toBeInTheDocument();

    await user.type(input, "{Enter}");
    expect(compNames(app).sort()).toEqual(["module1", FIRST, SECOND].sort());
    expect(Array.from(app.editorState().selectedCompNames)).toEqual([FIRST]);
  });

  it("explains an invalid name", async () => {
    const { user } = await setup();
    await user.click(screen.getByText(FIRST));
    fireEvent.change(screen.getByDisplayValue(FIRST), { target: { value: "1bad" } });
    expect(await screen.findByText(/Must Start with a Letter/)).toBeInTheDocument();
  });

  it("clears the explanation once the name is valid again", async () => {
    const { user } = await setup();
    await user.click(screen.getByText(FIRST));
    const input = screen.getByDisplayValue(FIRST);
    fireEvent.change(input, { target: { value: "1bad" } });
    expect(await screen.findByText(/Must Start with a Letter/)).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "fine2" } });
    await waitFor(() => expect(screen.queryByText(/Must Start with a Letter/)).not.toBeInTheDocument());
  });

  it("keeps the old name when the edit ends with the unchanged name", async () => {
    const { app, user } = await setup();
    await user.click(screen.getByText(FIRST));
    await user.type(screen.getByDisplayValue(FIRST), "{Enter}");
    expect(compNames(app)).toContain(FIRST);
    expect(Array.from(app.editorState().selectedCompNames)).toEqual([FIRST]);
  });

  it("offers the documentation and the playground of the component type and opens them in a new tab", async () => {
    const open = jest.spyOn(window, "open").mockImplementation(() => null);
    registerRestorer(() => open.mockRestore());
    const { user } = await setup();
    await openMenu(user);
    await user.click(await screen.findByText("View Documentation"));
    expect(open).toHaveBeenLastCalledWith(DOC_URL, "_blank");

    await openMenu(user);
    await user.click(await screen.findByText("View interactive Playground"));
    expect(open).toHaveBeenLastCalledWith(PLAYGROUND_URL, "_blank");
  });

  it("offers no upgrade entries for a component that is not remote", async () => {
    const { user } = await setup();
    await openMenu(user);
    await screen.findByText("View Documentation");
    expect(screen.queryByText("Upgrade to Latest Version")).not.toBeInTheDocument();
    expect(screen.queryByText(/Current version/)).not.toBeInTheDocument();
  });

  it("deletes the selected component and clears the selection", async () => {
    const { app, user } = await setup();
    await openMenu(user);
    await user.click(await screen.findByText("Delete"));
    await waitFor(() => expect(compNames(app)).not.toContain(FIRST));
    expect(compNames(app).sort()).toEqual(["module1", SECOND].sort());
    expect(await screen.findByText("nothing selected")).toBeInTheDocument();
  });

  describe("for a module", () => {
    it("offers the module documentation, no playground and an edit entry that opens the module", async () => {
      const open = jest.spyOn(window, "open").mockImplementation(() => null);
      registerRestorer(() => open.mockRestore());
      const { user } = await setup("module1");
      await openMenu(user);
      expect(await screen.findByText("Edit")).toBeInTheDocument();
      expect(screen.queryByText("View interactive Playground")).not.toBeInTheDocument();

      await user.click(screen.getByText("View Documentation"));
      expect(open).toHaveBeenLastCalledWith(MODULE_DOC_URL, "_blank");

      await openMenu(user);
      await user.click(await screen.findByText("Edit"));
      expect(open).toHaveBeenLastCalledWith(expect.stringContaining(MODULE_APP_ID));
    });

    it("has no edit entry for an ordinary component", async () => {
      const { user } = await setup();
      await openMenu(user);
      await screen.findByText("Delete");
      expect(screen.queryByText("Edit")).not.toBeInTheDocument();
    });
  });

  describe("with a property search", () => {
    it("shows the search icon only when a search is given", async () => {
      await setup(FIRST, { withSearch: false });
      expect(screen.getByText(FIRST)).toBeInTheDocument();
      expect(screen.queryByText(SEARCH_ICON)).not.toBeInTheDocument();
    });

    it("shows the search icon when a search is given", async () => {
      await setup(FIRST, { withSearch: true });
      expect(screen.getByText(SEARCH_ICON)).toBeInTheDocument();
    });

    it("opens the search box, reports what is typed and clears the text when it is closed", async () => {
      const { user } = await setup(FIRST, { withSearch: true });
      expect(screen.queryByPlaceholderText("Search")).not.toBeInTheDocument();
      await user.click(screen.getByText(SEARCH_ICON));
      const box = await screen.findByPlaceholderText("Search");

      fireEvent.change(box, { target: { value: "color" } });
      expect(screen.getByTestId("search-text")).toHaveTextContent("color");

      await user.click(screen.getByText(SEARCH_ICON));
      expect(screen.queryByPlaceholderText("Search")).not.toBeInTheDocument();
      expect(screen.getByTestId("search-text")).toBeEmptyDOMElement();
    });

    it("closes the search box when another component is selected", async () => {
      const { app, user } = await setup(FIRST, { withSearch: true });
      await user.click(screen.getByText(SEARCH_ICON));
      await screen.findByPlaceholderText("Search");
      act(() => {
        app.editorState().setSelectedCompNames(new Set([SECOND]));
      });
      expect(await screen.findByText(SECOND)).toBeInTheDocument();
      expect(screen.queryByPlaceholderText("Search")).not.toBeInTheDocument();
    });
  });
});

describe("[CompName] remote components", () => {
  const REMOTE_TYPE = "remote#github#some-pkg@1.2.3#myComp";

  /** A remote component type cannot be mounted in a test root (it would load the package), so the context is a thin one. */
  function renderRemote(compType: string) {
    stubMatchMedia(false);
    const selected = { children: { compType: { getView: () => compType } } };
    const editorState = {
      selectedComps: () => ({ a: selected }),
      rename: jest.fn(() => true),
      checkRename: jest.fn(() => ""),
      setSelectedCompNames: jest.fn(),
    } as any;
    return {
      editorState,
      ...render(
        <EditorStoreProvider store={createEditorStore()}>
          <EditorContext.Provider value={editorState}>
            <CompName name="a" />
          </EditorContext.Provider>
        </EditorStoreProvider>
      ),
    };
  }

  it("shows the installed version and the upgrade entry", async () => {
    renderRemote(REMOTE_TYPE);
    await openMenu(setupUser());
    expect(await screen.findByText("Current version: 1.2.3")).toBeInTheDocument();
    expect(screen.getByText("Upgrade to Latest Version")).toBeInTheDocument();
  });

  it("starts one upgrade at a time", async () => {
    let finish!: () => void;
    const upgrade = jest.spyOn(GridCompOperator, "upgradeCurrentComp").mockImplementation(
      () => new Promise<void>((resolve) => (finish = resolve))
    );
    registerRestorer(() => upgrade.mockRestore());
    const user = setupUser();
    renderRemote(REMOTE_TYPE);
    await openMenu(user);
    await user.click(await screen.findByText("Upgrade to Latest Version"));
    await openMenu(user);
    await user.click(await screen.findByText("Upgrade to Latest Version"));
    expect(upgrade).toHaveBeenCalledTimes(1);

    await act(async () => finish());
    await openMenu(user);
    await user.click(await screen.findByText("Upgrade to Latest Version"));
    expect(upgrade).toHaveBeenCalledTimes(2);
  });

  it("lets the version entry be clicked without effect", async () => {
    const user = setupUser();
    const { editorState } = renderRemote(REMOTE_TYPE);
    await openMenu(user);
    await user.click(await screen.findByText("Current version: 1.2.3"));
    expect(editorState.rename).not.toHaveBeenCalled();
  });
});
