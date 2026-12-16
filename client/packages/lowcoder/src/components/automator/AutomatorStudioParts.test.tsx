import { AssistantRuntimeProvider, ComposerPrimitive, ThreadPrimitive, useAui, useAuiState, useLocalRuntime } from "@assistant-ui/react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ReactElement } from "react";
import { useTheme } from "styled-components";
import { EditorContext } from "comps/editorState";
import { trans } from "i18n";
import { stubExecCommandCopy, stubMatchMedia } from "test/browser.test.helpers";
import { renderPage } from "test/pageHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { spyOnConsole } from "comps/comps/preLoadComp/preLoadFixtures.test.helpers";
import { AutomatorHeader } from "./AutomatorHeader";
import { AutomatorHistory } from "./AutomatorHistory";
import { AutomatorLanguageGuide } from "./AutomatorLanguageGuide";
import { AutomatorRecipeMessage } from "./AutomatorRecipeMessage";
import { AutomatorStart } from "./AutomatorStart";
import { automatorColor, AutomatorTheme } from "./AutomatorTheme";
import { AutomatorWelcome } from "./AutomatorWelcome";
import { exampleAutomatorRecipe } from "./recipeExample";

const APPLICATION_ID = "abc123";
const PRELOAD_ID = `app-${APPLICATION_ID}`;
const PREVIEW_URL = "https://example.test/preview";
const BRAND_COLOR = "#c2185b";
const ANTD_DEFAULT_PRIMARY = "#1677ff";
const ORG_ID = "org-1";

let user: ReturnType<typeof setupUser>;

beforeEach(() => {
  stubMatchMedia(false);
  user = setupUser();
});

// ---- header -----------------------------------------------------------------------------------------------------

describe("AutomatorHeader", () => {
  const QUERY_OPTIONS = [
    { label: "automatorAI1", value: "automatorAI1" },
    { label: "automatorAI2", value: "automatorAI2" },
  ];

  function renderHeader(props: Partial<Parameters<typeof AutomatorHeader>[0]> = {}) {
    const handlers = { onSelect: jest.fn(), onSetup: jest.fn(), onLanguage: jest.fn(), onExpand: jest.fn() };
    const view = render(
      <AutomatorHeader hasAccess queryName="automatorAI1" queryOptions={QUERY_OPTIONS} expanded={false} {...handlers} {...props} />
    );
    return { ...handlers, ...view };
  }

  it("shows the brand and the selected query on the connection button", () => {
    renderHeader();
    expect(screen.getByRole("heading", { name: "Automator" })).toBeInTheDocument();
    const button = screen.getByRole("button", { name: trans("automator.studio.connection") });
    expect(within(button).getByText("automatorAI1")).toBeInTheDocument();
    expect(button).toHaveAttribute("aria-expanded", "false");
  });

  it("names the connection button after the connection while no query is selected", () => {
    renderHeader({ queryName: undefined });
    const button = screen.getByRole("button", { name: trans("automator.studio.connection") });
    expect(within(button).getByText(trans("automator.studio.connection"))).toBeInTheDocument();
  });

  it("offers no connection control without access, but keeps the other actions", () => {
    renderHeader({ hasAccess: false });
    expect(screen.queryByRole("button", { name: trans("automator.studio.connection") })).toBeNull();
    expect(screen.getByRole("button", { name: trans("automator.language.open") })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: trans("automator.studio.expand") })).toBeInTheDocument();
  });

  it("opens the connection panel and reports the query the user picks", async () => {
    const { onSelect } = renderHeader({ queryName: undefined });
    await user.click(screen.getByRole("button", { name: trans("automator.studio.connection") }));
    expect(await screen.findByText(trans("automator.studio.connectionDescription"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: trans("automator.studio.connection") })).toHaveAttribute("aria-expanded", "true");
    await user.click(screen.getByRole("combobox"));
    fireEvent.click(await screen.findByText("automatorAI2", { selector: ".ant-select-item-option-content" }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith("automatorAI2");
  });

  it("reports an empty name when the user clears the selection", async () => {
    const { onSelect } = renderHeader();
    await user.click(screen.getByRole("button", { name: trans("automator.studio.connection") }));
    await screen.findByText(trans("automator.studio.connectionDescription"));
    const clear = document.querySelector(".ant-select-clear") as HTMLElement;
    expect(clear).not.toBeNull();
    fireEvent.mouseDown(clear);
    expect(onSelect).toHaveBeenCalledWith("");
  });

  it("closes the panel and starts the setup from its button", async () => {
    const { onSetup } = renderHeader();
    const trigger = screen.getByRole("button", { name: trans("automator.studio.connection") });
    await user.click(trigger);
    await user.click(await screen.findByRole("button", { name: trans("automator.panel.setup") }));
    expect(onSetup).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(trigger).toHaveAttribute("aria-expanded", "false"));
  });

  it("opens the language guide from its button", async () => {
    const { onLanguage } = renderHeader();
    await user.click(screen.getByRole("button", { name: trans("automator.language.open") }));
    expect(onLanguage).toHaveBeenCalledTimes(1);
  });

  it("links the documentation in a new tab without leaking the opener", () => {
    renderHeader();
    const docs = screen.getByRole("link", { name: trans("comp.menuViewDocs") });
    expect(docs).toHaveAttribute("href", trans("docUrls.githubAutomator"));
    expect(docs).toHaveAttribute("target", "_blank");
    expect(docs).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("offers to expand the panel and reports the click", async () => {
    const { onExpand } = renderHeader({ expanded: false });
    expect(screen.queryByRole("button", { name: trans("automator.studio.restore") })).toBeNull();
    await user.click(screen.getByRole("button", { name: trans("automator.studio.expand") }));
    expect(onExpand).toHaveBeenCalledTimes(1);
  });

  it("offers to restore the panel size once expanded", async () => {
    const { onExpand } = renderHeader({ expanded: true });
    expect(screen.queryByRole("button", { name: trans("automator.studio.expand") })).toBeNull();
    await user.click(screen.getByRole("button", { name: trans("automator.studio.restore") }));
    expect(onExpand).toHaveBeenCalledTimes(1);
  });
});

// ---- thread parts: they need a runtime -------------------------------------------------------------------------

const ASSISTANT_REPLY = "ok";

function Runtime({ children, onRun }: { children: ReactElement | ReactElement[]; onRun?: () => void }) {
  const runtime = useLocalRuntime({
    async run() {
      onRun?.();
      return { content: [{ type: "text", text: ASSISTANT_REPLY }] };
    },
  });
  return <AssistantRuntimeProvider runtime={runtime}>{children}</AssistantRuntimeProvider>;
}

function ThreadProbe() {
  const aui = useAui();
  const count = useAuiState((state) => state.threads.threadIds.length);
  const main = useAuiState((state) => state.threads.mainThreadId);
  const listed = useAuiState((state) => state.threads.threadIds[0]);
  return (
    <>
      <output aria-label="thread count">{count}</output>
      <output aria-label="main thread">{main}</output>
      <output aria-label="listed thread">{listed}</output>
      <button type="button" onClick={() => aui.thread().append("hello")}>send hello</button>
    </>
  );
}

describe("AutomatorHistory", () => {
  const renderHistory = () =>
    render(
      <Runtime>
        <AutomatorHistory />
        <ThreadProbe />
      </Runtime>
    );

  it("starts collapsed with a new-build and an open-history button", () => {
    renderHistory();
    const aside = screen.getByRole("complementary", { name: trans("automator.studio.history") });
    expect(aside).not.toHaveClass("is-open");
    expect(within(aside).getByRole("button", { name: trans("automator.studio.newBuild") })).toBeInTheDocument();
    expect(within(aside).getByRole("button", { name: trans("automator.studio.history") })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: trans("automator.studio.hideHistory") })).toBeNull();
  });

  it("opens the list of builds with its own new-build button, and collapses again", async () => {
    renderHistory();
    await user.click(screen.getByRole("button", { name: trans("automator.studio.history") }));
    const aside = screen.getByRole("complementary", { name: trans("automator.studio.history") });
    expect(aside).toHaveClass("is-open");
    expect(within(aside).getByText(trans("automator.studio.newBuild"))).toBeInTheDocument();
    await user.click(within(aside).getByRole("button", { name: trans("automator.studio.hideHistory") }));
    expect(aside).not.toHaveClass("is-open");
    expect(within(aside).getByRole("button", { name: trans("automator.studio.newBuild") })).toBeInTheDocument();
  });

  it("starts a new build from the collapsed bar: the open thread changes and the old one is kept", async () => {
    renderHistory();
    await user.click(screen.getByRole("button", { name: "send hello" }));
    await waitFor(() => expect(Number(screen.getByLabelText("thread count").textContent)).toBe(1));
    const first = screen.getByLabelText("main thread").textContent;
    await user.click(screen.getByRole("button", { name: trans("automator.studio.newBuild") }));
    await waitFor(() => expect(screen.getByLabelText("main thread").textContent).not.toBe(first));
    // the fresh thread is listed only once it has a message, so the used one is still the single listed thread
    expect(Number(screen.getByLabelText("thread count").textContent)).toBe(1);
    expect(screen.getByLabelText("listed thread").textContent).toBe(first);
    expect(screen.getByRole("complementary", { name: trans("automator.studio.history") })).not.toHaveClass("is-open");
  });
});

describe("AutomatorStart", () => {
  const SUGGESTIONS = [
    { label: trans("automator.studio.dashboard"), prompt: trans("automator.studio.dashboardPrompt") },
    { label: trans("automator.studio.tasks"), prompt: trans("automator.studio.tasksPrompt") },
    { label: trans("automator.studio.refine"), prompt: trans("automator.studio.refinePrompt") },
  ];

  function renderStart(onRun = jest.fn()) {
    render(
      <Runtime onRun={onRun}>
        <ThreadPrimitive.Root>
          <AutomatorStart />
          <ComposerPrimitive.Root>
            <ComposerPrimitive.Input aria-label="composer" />
          </ComposerPrimitive.Root>
        </ThreadPrimitive.Root>
      </Runtime>
    );
    return onRun;
  }

  it("introduces the studio and lists three suggestions", () => {
    renderStart();
    expect(screen.getByRole("heading", { name: trans("automator.studio.startTitle") })).toBeInTheDocument();
    expect(screen.getByText(trans("automator.studio.startDescription"))).toBeInTheDocument();
    for (const { label } of SUGGESTIONS) {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    }
  });

  it.each(SUGGESTIONS.map((suggestion, index) => [index, suggestion] as const))(
    "suggestion %i fills the composer with its prompt and sends nothing",
    async (_index, { label, prompt }) => {
      const onRun = renderStart();
      await user.click(screen.getByRole("button", { name: label }));
      await waitFor(() => expect(screen.getByLabelText("composer")).toHaveValue(prompt));
      expect(onRun).not.toHaveBeenCalled();
    }
  );

  it("replaces the previous suggestion when another one is chosen", async () => {
    renderStart();
    await user.click(screen.getByRole("button", { name: SUGGESTIONS[0].label }));
    await waitFor(() => expect(screen.getByLabelText("composer")).toHaveValue(SUGGESTIONS[0].prompt));
    await user.click(screen.getByRole("button", { name: SUGGESTIONS[2].label }));
    await waitFor(() => expect(screen.getByLabelText("composer")).toHaveValue(SUGGESTIONS[2].prompt));
  });
});

// ---- recipe message ---------------------------------------------------------------------------------------------

describe("AutomatorRecipeMessage", () => {
  const RECIPE = [
    { action: "place_component", component_name: "title1" },
    { action: "set_properties", component_name: "title1" },
  ];
  const STARTED = 1_000;
  const FINISHED = 6_000;

  function build(overrides: Record<string, unknown> = {}) {
    return {
      automatorBuild: {
        version: 1, applicationId: APPLICATION_ID, phase: "complete", startedAt: STARTED, finishedAt: FINISHED,
        steps: [{ action: "place_component", name: "title1", status: "done" }], ...overrides,
      },
    };
  }

  function renderMessage(props: { args?: unknown; result?: unknown }, preloadId: string | null = PRELOAD_ID) {
    const Message = AutomatorRecipeMessage as any;
    const editor = preloadId === null ? undefined : ({ rootComp: { preloadId } } as any);
    return render(
      <EditorContext.Provider value={editor}>
        <Message toolName="execute_automator_actions" args={props.args} result={props.result} />
      </EditorContext.Provider>
    );
  }

  it("shows the recipe button with the action count before there is a report", () => {
    renderMessage({ args: { actions: RECIPE } });
    expect(screen.getByText(trans("automator.language.json"))).toBeInTheDocument();
    expect(screen.getByText(trans("automator.studio.recipeCount", { count: RECIPE.length }))).toBeInTheDocument();
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("counts zero actions when the arguments carry no list", () => {
    renderMessage({ args: { actions: "oops" } });
    expect(screen.getByText(trans("automator.studio.recipeCount", { count: 0 }))).toBeInTheDocument();
  });

  it("opens the language guide with this recipe and closes it again", async () => {
    renderMessage({ args: { actions: RECIPE } });
    await user.click(screen.getByRole("button", { name: new RegExp(trans("automator.language.json")) }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(trans("automator.language.savedNote"))).toBeInTheDocument();
    expect(within(dialog).getByLabelText(trans("automator.language.code")).textContent).toBe(JSON.stringify({ actions: RECIPE }, null, 2));
    await user.click(within(dialog).getByRole("button", { name: trans("automator.language.close") }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows the finished build card for the stored report of this app, with a working preview", async () => {
    const open = jest.spyOn(window, "open").mockImplementation(() => null);
    registerRestorer(() => open.mockRestore());
    renderMessage({ args: { actions: RECIPE }, result: build() });
    expect(screen.getByLabelText(trans("automator.build.completeTitle"))).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: trans("automator.build.preview") }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0]).toBe(`/apps/${APPLICATION_ID}/preview`);
  });

  it("opens the recipe from the build card", async () => {
    renderMessage({ args: { actions: RECIPE }, result: build() });
    await user.click(screen.getByRole("button", { name: trans("automator.build.recipe") }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("ignores a report written for another app and falls back to the recipe button", () => {
    renderMessage({ args: { actions: RECIPE }, result: build({ applicationId: "other" }) });
    expect(screen.queryByLabelText(trans("automator.build.completeTitle"))).toBeNull();
    expect(screen.getByText(trans("automator.studio.recipeCount", { count: RECIPE.length }))).toBeInTheDocument();
  });

  it("treats every stored report as foreign when there is no editor, so none is shown", () => {
    renderMessage({ args: { actions: RECIPE }, result: build() }, null);
    expect(screen.queryByLabelText(trans("automator.build.completeTitle"))).toBeNull();
    expect(screen.getByText(trans("automator.studio.recipeCount", { count: RECIPE.length }))).toBeInTheDocument();
  });
});

// ---- language guide: states the existing tests do not reach --------------------------------------------------

describe("AutomatorLanguageGuide", () => {
  const RECIPE = [{ action: "place_component", component_name: "title1", component_type: "text" }];

  it("explains that the example is not a saved build, and a saved recipe is", () => {
    const { unmount } = render(<AutomatorLanguageGuide onClose={jest.fn()} />);
    expect(screen.getByText(trans("automator.language.exampleNote"))).toBeInTheDocument();
    expect(screen.getByLabelText(trans("automator.language.code")).textContent).toBe(JSON.stringify({ actions: exampleAutomatorRecipe() }, null, 2));
    unmount();
    render(<AutomatorLanguageGuide onClose={jest.fn()} recipe={RECIPE} />);
    expect(screen.getByText(trans("automator.language.savedNote"))).toBeInTheDocument();
    expect(screen.queryByText(trans("automator.language.exampleNote"))).toBeNull();
    expect(screen.getByLabelText(trans("automator.language.code")).textContent).toBe(JSON.stringify({ actions: RECIPE }, null, 2));
  });

  it("treats an empty recipe like no recipe and shows the example", () => {
    render(<AutomatorLanguageGuide onClose={jest.fn()} recipe={[]} />);
    expect(screen.getByText(trans("automator.language.exampleNote"))).toBeInTheDocument();
  });

  it("confirms a copy, and withdraws the confirmation when the view changes", async () => {
    const copied = stubExecCommandCopy();
    render(<AutomatorLanguageGuide onClose={jest.fn()} recipe={RECIPE} />);
    await user.click(screen.getByRole("button", { name: new RegExp(trans("automator.language.copy")) }));
    expect(screen.getByRole("status")).toHaveTextContent(trans("automator.language.copied"));
    expect(copied.copied()).toEqual([JSON.stringify({ actions: RECIPE }, null, 2)]);
    await user.click(screen.getByText(trans("automator.language.javascript")));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("asks the user to copy by hand when the browser refuses", async () => {
    spyOnConsole("error");
    const prompt = jest.spyOn(window, "prompt").mockImplementation(() => null);
    registerRestorer(() => prompt.mockRestore());
    const execCommand = jest.fn(() => false);
    const original = Object.getOwnPropertyDescriptor(document, "execCommand");
    Object.defineProperty(document, "execCommand", { configurable: true, writable: true, value: execCommand });
    registerRestorer(() => {
      if (original) Object.defineProperty(document, "execCommand", original);
      else delete (document as any).execCommand;
    });
    render(<AutomatorLanguageGuide onClose={jest.fn()} recipe={RECIPE} />);
    await user.click(screen.getByRole("button", { name: new RegExp(trans("automator.language.copy")) }));
    expect(screen.getByRole("status")).toHaveTextContent(trans("automator.language.copyFailed"));
  });

  it("closes from the footer button and from the modal cancel", async () => {
    const onClose = jest.fn();
    render(<AutomatorLanguageGuide onClose={onClose} />);
    await user.click(screen.getByRole("button", { name: trans("automator.language.close") }));
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

// ---- welcome ---------------------------------------------------------------------------------------------------

describe("AutomatorWelcome", () => {
  function renderWelcome(subscribed: boolean) {
    const onSetup = jest.fn();
    const onLanguage = jest.fn();
    renderPage(<AutomatorWelcome subscribed={subscribed} onSetup={onSetup} onLanguage={onLanguage} previewUrl={PREVIEW_URL} />);
    return { onSetup, onLanguage };
  }

  it("invites a visitor without a subscription to explore and to see the demo, and offers no setup", () => {
    renderWelcome(false);
    expect(screen.getByText(trans("automator.welcome.eyebrow"))).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: trans("automator.welcome.title") })).toBeInTheDocument();
    expect(screen.getByText(trans("automator.welcome.note"))).toBeInTheDocument();
    const explore = screen.getByRole("link", { name: trans("automator.welcome.explore") });
    expect(explore).toHaveAttribute("href", PREVIEW_URL);
    expect(explore).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByRole("link", { name: trans("automator.welcome.seeDemo") })).toHaveAttribute("href", `${PREVIEW_URL}#demo`);
    expect(screen.queryByRole("button", { name: trans("automator.welcome.setup") })).toBeNull();
  });

  it("welcomes a subscriber with the setup button instead of the links", async () => {
    const { onSetup } = renderWelcome(true);
    expect(screen.getByText(trans("automator.welcome.connectedEyebrow"))).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: trans("automator.welcome.connectedTitle") })).toBeInTheDocument();
    expect(screen.getByText(trans("automator.welcome.connectedNote"))).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: trans("automator.welcome.explore") })).toBeNull();
    expect(screen.queryByRole("link", { name: trans("automator.welcome.seeDemo") })).toBeNull();
    await user.click(screen.getByRole("button", { name: trans("automator.welcome.setup") }));
    expect(onSetup).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])("opens the language guide from its button (subscribed: %s)", async (subscribed) => {
    const { onLanguage } = renderWelcome(subscribed);
    await user.click(screen.getByRole("button", { name: trans("automator.language.open") }));
    expect(onLanguage).toHaveBeenCalledTimes(1);
  });
});

// ---- theme -----------------------------------------------------------------------------------------------------

describe("AutomatorTheme and automatorColor", () => {
  function ThemeProbe() {
    const theme = useTheme() as { automator?: Record<string, string> };
    return <output aria-label="probe">{theme.automator?.colorPrimary ?? "none"}</output>;
  }

  const probe = () => screen.getByLabelText("probe").textContent;

  it("falls back to the stock accent colours outside a theme", () => {
    const empty = { theme: {} } as any;
    expect(automatorColor.accent(empty)).toBe("#1677ff");
    expect(automatorColor.accentHover(empty)).toBe("#4096ff");
    expect(automatorColor.accentText(empty)).toBe("#1677ff");
    expect(automatorColor.accentBg(empty)).toBe("#e6f4ff");
    expect(automatorColor.accentBorder(empty)).toBe("#91caff");
    expect(automatorColor.onAccent(empty)).toBe("#fff");
  });

  it("prefers the colours of the Automator theme over the fallbacks", () => {
    const themed = { theme: { automator: { colorPrimary: "#123456", colorTextLightSolid: "#fefefe" } } } as any;
    expect(automatorColor.accent(themed)).toBe("#123456");
    expect(automatorColor.onAccent(themed)).toBe("#fefefe");
    expect(automatorColor.accentBg(themed)).toBe("#e6f4ff");
  });

  it("uses the antd primary colour when there is no branding", () => {
    renderPage(<AutomatorTheme><ThemeProbe /></AutomatorTheme>);
    expect(probe()).toBe(ANTD_DEFAULT_PRIMARY);
  });

  it("uses the global branding colour", () => {
    renderPage(<AutomatorTheme><ThemeProbe /></AutomatorTheme>, {
      preloadedState: { ui: { enterprise: { globalBranding: { config_set: { mainBrandingColor: BRAND_COLOR } } } } } as any,
    });
    expect(probe()).toBe(BRAND_COLOR);
  });

  it("prefers the branding of the current workspace over the global one", () => {
    renderPage(<AutomatorTheme><ThemeProbe /></AutomatorTheme>, {
      preloadedState: {
        ui: {
          users: { user: { currentOrgId: ORG_ID } },
          enterprise: {
            globalBranding: { config_set: { mainBrandingColor: "#111111" } },
            workspaceBranding: { orgId: ORG_ID, config_set: { mainBrandingColor: BRAND_COLOR } },
          },
        },
      } as any,
    });
    expect(probe()).toBe(BRAND_COLOR);
  });

  it("ignores the branding of another workspace", () => {
    renderPage(<AutomatorTheme><ThemeProbe /></AutomatorTheme>, {
      preloadedState: {
        ui: {
          users: { user: { currentOrgId: ORG_ID } },
          enterprise: { workspaceBranding: { orgId: "someone-else", config_set: { mainBrandingColor: BRAND_COLOR } } },
        },
      } as any,
    });
    expect(probe()).toBe(ANTD_DEFAULT_PRIMARY);
  });

  it("falls back to the antd colour when the branding has no main colour", () => {
    renderPage(<AutomatorTheme><ThemeProbe /></AutomatorTheme>, {
      preloadedState: { ui: { enterprise: { globalBranding: { config_set: {} } } } } as any,
    });
    expect(probe()).toBe(ANTD_DEFAULT_PRIMARY);
  });
});
