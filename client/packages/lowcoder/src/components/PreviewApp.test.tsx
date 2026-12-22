import { render, screen } from "@testing-library/react";
import { useContext } from "react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { loadComps } from "comps/index-test";
import { reduxStore } from "redux/store/store";
import { ExternalEditorContext, ExternalEditorContextState } from "util/context/ExternalEditorContext";
import { stubElementSizes, stubMatchMedia } from "test/browser.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import PreviewApp from "./PreviewApp";

// The preview mounts a `RootComp`, which imports the production store: the whole suite gets the shared test store.
jest.mock("redux/store/store", () => require("test/pageHarness.test.helpers").createSingletonStoreModule());

const LAZY_EDITOR_VIEW_TIMEOUT_MS = 25000;
const FIRST_TEXT = "preview text";
const SECOND_TEXT = "text after the theme change";
const THEME = { primary: "#ff0000", textDark: "#000000", textLight: "#ffffff", canvas: "#eeeeee", primarySurface: "#ffffff" } as any;
const OTHER_THEME = { ...THEME, primary: "#0000ff" };

const dslWith = (text: string) =>
  ({
    ui: {
      items: { t1: { compType: "text", comp: { text }, name: "text1" } },
      layout: { t1: { i: "t1", x: 0, y: 0, w: 6, h: 5 } },
    },
    hooks: [],
  }) as any;

function Preview(props: { theme: any; text: string; style?: React.CSSProperties }) {
  return (
    <Provider store={reduxStore}>
      <MemoryRouter>
        <PreviewApp theme={props.theme} dsl={dslWith(props.text)} style={props.style} />
      </MemoryRouter>
    </Provider>
  );
}

/** The context value an unprovided consumer gets: the module level default object that PreviewApp writes to. */
function captureDefaultContext() {
  let captured!: ExternalEditorContextState;
  function Probe() {
    captured = useContext(ExternalEditorContext);
    return null;
  }
  render(<Probe />);
  const before = { readOnly: captured.readOnly, hideHeader: captured.hideHeader };
  registerRestorer(() => {
    captured.readOnly = before.readOnly;
    captured.hideHeader = before.hideHeader;
  });
  return captured;
}

describe("[PreviewApp]", () => {
  beforeAll(() => loadComps());
  beforeEach(() => {
    stubElementSizes(1000);
    stubMatchMedia(false);
  });

  it("renders the app of the dsl in a box with the given style", async () => {
    captureDefaultContext();
    const { container } = render(<Preview theme={THEME} text={FIRST_TEXT} style={{ height: "123px" }} />);
    expect(await screen.findByText(FIRST_TEXT, {}, { timeout: LAZY_EDITOR_VIEW_TIMEOUT_MS })).toBeInTheDocument();
    expect(container.firstElementChild).toHaveStyle({ height: "123px" });
  }, 30000);

  it("shows the app read-only", async () => {
    captureDefaultContext();
    const { container } = render(<Preview theme={THEME} text={FIRST_TEXT} />);
    await screen.findByText(FIRST_TEXT, {}, { timeout: LAZY_EDITOR_VIEW_TIMEOUT_MS });
    expect(container.querySelector(".lowcoder-app-canvas")).toHaveAttribute("readonly");
  }, 30000);

  it("builds the view again when the theme changes", async () => {
    captureDefaultContext();
    const { rerender } = render(<Preview theme={THEME} text={FIRST_TEXT} />);
    await screen.findByText(FIRST_TEXT, {}, { timeout: LAZY_EDITOR_VIEW_TIMEOUT_MS });
    rerender(<Preview theme={OTHER_THEME} text={SECOND_TEXT} />);
    expect(await screen.findByText(SECOND_TEXT)).toBeInTheDocument();
    expect(screen.queryByText(FIRST_TEXT)).not.toBeInTheDocument();
  }, 30000);

  describe("the editor context it is rendered in", () => {
    let defaultContext: ExternalEditorContextState;
    beforeEach(async () => {
      defaultContext = captureDefaultContext();
      render(<Preview theme={THEME} text={FIRST_TEXT} />);
      await screen.findByText(FIRST_TEXT, {}, { timeout: LAZY_EDITOR_VIEW_TIMEOUT_MS });
    }, 30000);

    // COV-DEF-201: PreviewApp writes into the shared default editor context (plans/coverage-defects.md)
    it.failing("COV-DEF-201 leaves the default ExternalEditorContext value untouched", () => {
      expect(defaultContext.readOnly).toBeUndefined();
      expect(defaultContext.hideHeader).toBeUndefined();
    });
  });
});
