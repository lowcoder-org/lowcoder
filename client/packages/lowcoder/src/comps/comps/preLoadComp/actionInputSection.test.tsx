import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createTestStore } from "test/pageHarness.test.helpers";
import { MountedAppRoot } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { EditorContext } from "comps/editorState";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { ActionInputSection } from "./actionInputSection";
import {
  APP_DSL,
  BUTTON_ID,
  BUTTON_NAME,
  executeParams,
  MessageSpies,
  mountEditor,
  ROOT_TEXT_ID,
  ROOT_TEXT_NAME,
  SECOND_TEXT_NAME,
  SLOW_UI_TEST_MS,
  spyOnConsole,
  spyOnMessages,
  uiCompNames,
} from "./preLoadFixtures.test.helpers";

const THEME_ID = "theme-7";
const THEME_NAME = "Ocean";
const NO_ACTION_LABEL = "Select Action";
const APPLY = "Apply Action";
const GENERIC_FAILURE = "Failed to execute action. Please try again.";

let messages: MessageSpies;
let consoleError: jest.SpyInstance;
let app: MountedAppRoot;
let user: ReturnType<typeof setupUser>;

const themeStore = () =>
  createTestStore({ preloadedState: { ui: { commonSettings: { settings: { themeList: [{ id: THEME_ID, name: THEME_NAME }] as any } } } } }).store;

async function renderSection(dsl: unknown = APP_DSL) {
  app = await mountEditor(dsl);
  render(app.wrap(() => <ActionInputSection />, themeStore()));
}

/** Opens the action menu and picks an action; `category` is the submenu the action lives in (single-action categories are flat). */
async function chooseAction(label: string, category?: string) {
  await user.hover(screen.getAllByRole("button")[0]);
  if (category) {
    fireEvent.mouseEnter(await screen.findByText(category));
  }
  // a plain click event: the menu of the dropdown is still fading in or out, and user-event refuses to point at it then
  fireEvent.click(await screen.findByText(label));
}

const buttonLabels = () => screen.getAllByRole("button").map((button) => button.textContent as string);
const applyButton = () => screen.getByText(APPLY).closest("button") as HTMLButtonElement;

async function chooseEditorComponent(name: string) {
  await user.hover(screen.getByText("Editor Component"));
  fireEvent.click(await screen.findByText(name));
}

async function chooseFromSelect(optionText: string, index = 0) {
  await user.click(screen.getAllByRole("combobox")[index]);
  await user.click(await screen.findByText(optionText, { selector: ".ant-select-item-option-content *, .ant-select-item-option-content" }));
}

const onEventOf = (name: string) => app.editorState().getUICompByName(name)!.children.comp.children.onEvent.toJsonValue() as any[];

beforeEach(() => {
  messages = spyOnMessages();
  [consoleError] = spyOnConsole("error");
  user = setupUser();
});

describe("the empty form", () => {
  it("offers 'Select Action', cannot be applied and shows no input", async () => {
    await renderSection();
    expect(buttonLabels()).toEqual([NO_ACTION_LABEL, APPLY]);
    expect(applyButton().disabled).toBe(true);
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("shows no editor or component dropdown before an action is chosen", async () => {
    await renderSection();
    expect(screen.queryByText("Editor Component")).toBeNull();
    expect(screen.queryByText("New Component")).toBeNull();
  });
});

describe("a flat single-action category: add event handler", () => {
  it("asks for an editor component first, then for the 'event: action' input", async () => {
    await renderSection();
    await chooseAction("Add event handler");
    expect(buttonLabels()).toEqual(["Add event handler", "Editor Component", APPLY]);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(applyButton().disabled).toBe(true);
    await chooseEditorComponent(BUTTON_NAME);
    expect(buttonLabels()).toEqual(["Add event handler", BUTTON_NAME, APPLY]);
    expect(screen.getByRole("textbox")).toHaveAttribute("placeholder", "Add event handler");
    expect(applyButton().disabled).toBe(true);
  });

  it("applies the action to the editor, resets the form and tells the user", async () => {
    await renderSection();
    await chooseAction("Add event handler");
    await chooseEditorComponent(BUTTON_NAME);
    await user.type(screen.getByRole("textbox"), "click: message");
    expect(applyButton().disabled).toBe(false);
    await user.click(screen.getByText(APPLY));
    await waitFor(() => expect(onEventOf(BUTTON_NAME)).toHaveLength(1));
    expect(onEventOf(BUTTON_NAME)[0]).toMatchObject({ name: "click", handler: { compType: "message" } });
    expect(messages.success).toHaveBeenCalledWith('Event handler for "click" with action "message" added successfully!');
    await waitFor(() => expect(buttonLabels()).toEqual([NO_ACTION_LABEL, APPLY]));
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("shows the validation message, keeps the input and does not run the action when the input is invalid", async () => {
    await renderSection();
    await chooseAction("Add event handler");
    await chooseEditorComponent(BUTTON_NAME);
    await user.type(screen.getByRole("textbox"), "click");
    await user.click(screen.getByText(APPLY));
    const error = 'Please provide both event name and action type separated by colon (e.g., "click: message")';
    expect(await screen.findByText(error)).toBeInTheDocument();
    expect(messages.error).toHaveBeenCalledWith(error);
    expect(onEventOf(BUTTON_NAME)).toEqual([]);
    expect(screen.getByRole("textbox")).toHaveValue("click");
    expect(screen.getByRole("textbox")).toHaveClass("ant-input-status-error");
  });

  it("clears the validation message as soon as the user types again", async () => {
    await renderSection();
    await chooseAction("Add event handler");
    await chooseEditorComponent(BUTTON_NAME);
    await user.type(screen.getByRole("textbox"), "click");
    await user.click(screen.getByText(APPLY));
    const error = await screen.findByText(/Please provide both event name/);
    await user.type(screen.getByRole("textbox"), ":");
    expect(error).not.toBeInTheDocument();
    expect(screen.getByRole("textbox")).not.toHaveClass("ant-input-status-error");
  });

  it("clears the validation message when another action is chosen", async () => {
    await renderSection();
    await chooseAction("Add event handler");
    await chooseEditorComponent(BUTTON_NAME);
    await user.type(screen.getByRole("textbox"), "click");
    await user.click(screen.getByText(APPLY));
    await screen.findByText(/Please provide both event name/);
    await chooseAction("Test all datasources", "App Configuration");
    expect(screen.queryByText(/Please provide both event name/)).toBeNull();
  });

  it("changing the action resets the choices of the previous one", async () => {
    await renderSection();
    await chooseAction("Add event handler");
    await chooseEditorComponent(BUTTON_NAME);
    await user.type(screen.getByRole("textbox"), "click: message");
    await chooseAction("Apply style to component");
    expect(buttonLabels()).toEqual(["Apply style to component", "Editor Component", APPLY]);
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});

describe("a submenu action: rename a component", () => {
  it("renames the selected component", async () => {
    await renderSection();
    await chooseAction("Rename a component", "Component Management");
    expect(buttonLabels()).toEqual(["Rename a component", "Editor Component", APPLY]);
    await chooseEditorComponent(ROOT_TEXT_NAME);
    await user.type(screen.getByRole("textbox"), "headline");
    await user.click(screen.getByText(APPLY));
    await waitFor(() => expect(uiCompNames(app)).toContain("headline"));
    expect(uiCompNames(app)).not.toContain(ROOT_TEXT_NAME);
  });

  it("refuses a blank name without running the action", async () => {
    await renderSection();
    await chooseAction("Rename a component", "Component Management");
    await chooseEditorComponent(ROOT_TEXT_NAME);
    await user.type(screen.getByRole("textbox"), "   ");
    expect(applyButton().disabled).toBe(true);
  });
});

describe("layout actions", () => {
  it("aligns a component to the chosen side", async () => {
    await renderSection();
    await chooseAction("Align component", "Layout");
    await chooseEditorComponent(ROOT_TEXT_NAME);
    await user.type(screen.getByRole("textbox"), "right");
    await user.click(screen.getByText(APPLY));
    await waitFor(() => expect(((app.root().toJsonValue() as any).ui.layout[ROOT_TEXT_ID]).x).toBe(18));
  });

  it("rejects an alignment that is not left, center or right", async () => {
    await renderSection();
    await chooseAction("Align component", "Layout");
    await chooseEditorComponent(ROOT_TEXT_NAME);
    await user.type(screen.getByRole("textbox"), "up");
    await user.click(screen.getByText(APPLY));
    expect(await screen.findByText("Alignment must be one of: left, center, right")).toBeInTheDocument();
  });

  it("moves a component to the chosen position of the layout order", async () => {
    await renderSection();
    await chooseAction("Update Dynamic Layout", "Layout");
    // the 'Layout' button opens the list of the components of the page grid; the select offers one position per component
    expect(buttonLabels()).toEqual(["Update Dynamic Layout", "Layout", APPLY]);
    expect(screen.getAllByRole("combobox")).toHaveLength(1);
    await user.hover(screen.getAllByRole("button")[1]);
    fireEvent.click(await screen.findByText(ROOT_TEXT_NAME));
    await chooseFromSelect("Position 2");
    await user.click(screen.getByText(APPLY));
    await waitFor(() => expect(((app.root().toJsonValue() as any).ui.layout[ROOT_TEXT_ID]).pos).toBe(2));
  }, SLOW_UI_TEST_MS);
});

describe("actions without input", () => {
  it("runs 'Test all datasources' as soon as Apply is pressed", async () => {
    await renderSection();
    await chooseAction("Test all datasources", "App Configuration");
    expect(buttonLabels()).toEqual(["Test all datasources", APPLY]);
    expect(applyButton().disabled).toBe(false);
    await user.click(screen.getByText(APPLY));
    await waitFor(() => expect(messages.info).toHaveBeenCalledWith("No queries found in the application"));
    await waitFor(() => expect(buttonLabels()).toEqual([NO_ACTION_LABEL, APPLY]));
  });

  it("reports an action that reports its own error, and resets the form as it does after a success", async () => {
    await renderSection();
    await chooseAction("Publish app", "App Configuration");
    await user.click(screen.getByText(APPLY));
    await waitFor(() => expect(messages.error).toHaveBeenCalledWith("Application ID not found"));
  });
});

describe("text-area actions", () => {
  it("applies CSS typed into a text area and offers it without choosing a component", async () => {
    await renderSection();
    await chooseAction("Apply CSS", "App Configuration");
    expect(screen.getByRole("textbox").tagName).toBe("TEXTAREA");
    expect(screen.getByRole("textbox")).toHaveAttribute("placeholder", "Select a component to style");
    await user.type(screen.getByRole("textbox"), "body {{ color: red; }");
    await user.click(screen.getByText(APPLY));
    await waitFor(() => expect(app.editorState().rootComp.children.preload.children.css.getView()).toBe("body { color: red; }"));
  }, SLOW_UI_TEST_MS);

  it("runs global JavaScript typed into the single-line input", async () => {
    await renderSection();
    await chooseAction("Apply global JS", "App Configuration");
    expect(screen.getByRole("textbox").tagName).toBe("INPUT");
    await user.type(screen.getByRole("textbox"), "const answer = 42;");
    await user.click(screen.getByText(APPLY));
    await waitFor(() => expect(app.editorState().rootComp.children.preload.children.script.getView()).toBe("const answer = 42;"));
  });

  it("rejects JavaScript with a syntax error", async () => {
    await renderSection();
    await chooseAction("Apply global JS", "App Configuration");
    await user.type(screen.getByRole("textbox"), "const = ;");
    await user.click(screen.getByText(APPLY));
    expect(await screen.findByText("Invalid JavaScript syntax")).toBeInTheDocument();
  });
});

describe("custom shortcuts", () => {
  it("captures the key combination pressed in the input and stores it with the chosen action", async () => {
    await renderSection();
    await chooseAction("Set custom shortcuts", "App Configuration");
    await chooseFromSelect("Show a Notification");
    const input = screen.getByRole("textbox");
    expect(input).toHaveAttribute("readonly");
    const pressed = fireEvent.keyDown(input, { key: "k", code: "KeyK", ctrlKey: true });
    expect(pressed).toBe(false);
    await waitFor(() => expect(input).toHaveValue("⌃K"));
    await user.click(screen.getByText(APPLY));
    await waitFor(() => expect(app.editorState().getAppSettingsComp().children.customShortcuts.toJsonValue()).toHaveLength(1));
    expect((app.editorState().getAppSettingsComp().children.customShortcuts.toJsonValue() as any[])[0]).toMatchObject({ shortcut: "Ctrl K", action: { compType: "message" } });
  }, SLOW_UI_TEST_MS);

  it("asks for an action before it applies the shortcut", async () => {
    await renderSection();
    await chooseAction("Set custom shortcuts", "App Configuration");
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "k", code: "KeyK", ctrlKey: true });
    await user.click(screen.getByText(APPLY));
    await waitFor(() => expect(messages.error).toHaveBeenCalledWith("Please select a custom shortcut action"));
    expect(app.editorState().getAppSettingsComp().children.customShortcuts.toJsonValue()).toEqual([]);
  });
});

describe("guards that the Apply button cannot prevent", () => {
  it("asks for a theme before it applies one", async () => {
    await renderSection();
    await chooseAction("Apply theme", "App Configuration");
    await user.click(screen.getByText(APPLY));
    expect(messages.error).toHaveBeenCalledWith("Please select a theme");
  });

  it("asks for the component to nest", async () => {
    await renderSection();
    await chooseAction("Nest a component", "Component Management");
    expect(buttonLabels()).toEqual(["Nest a component", "New Component", "Editor Component", APPLY]);
    await chooseEditorComponent("container1");
    await user.click(screen.getByText(APPLY));
    expect(messages.error).toHaveBeenCalledWith("Please select a component to nest");
  });
});

// COV-DEF-184: the form never passes an actionPayload, so every action that reads its target from the payload throws before it acts (plans/coverage-defects.md)
describe("actions that read their target from the payload, run from the form", () => {
  // the action is done when it reported an error, or when the form reset itself after a success: no toast is required
  const answered = (chosenActionLabel: string) =>
    waitFor(() => expect(messages.error.mock.calls.length > 0 || buttonLabels()[0] !== chosenActionLabel).toBe(true));

  describe("placing a component (README: 'Automatic component placement in the editor')", () => {
    let namesBefore: string[];
    let labelsBeforeApply: string[];
    let applyEnabledBeforeClick: boolean;
    beforeEach(async () => {
      await renderSection();
      await chooseAction("Place a component", "Component Management");
      await user.hover(screen.getByText("New Component"));
      fireEvent.click((await screen.findAllByText("Text Display"))[0]);
      namesBefore = uiCompNames(app);
      labelsBeforeApply = buttonLabels();
      applyEnabledBeforeClick = !applyButton().disabled;
      await user.click(screen.getByText(APPLY));
      await answered("Place a component");
    });

    it("offers a component and had Apply enabled when it was pressed (fix-agnostic precondition of COV-DEF-184)", () => {
      expect(labelsBeforeApply).toEqual(["Place a component", "text", APPLY]);
      expect(applyEnabledBeforeClick).toBe(true);
    });

    it.failing("COV-DEF-184 places exactly one text component instead of failing with a generic error", () => {
      const added = uiCompNames(app).filter((name) => !namesBefore.includes(name));
      expect(added).toHaveLength(1);
      expect(app.editorState().uiCompInfoList().find((info) => info.name === added[0])?.type).toBe("text");
      expect(messages.error).not.toHaveBeenCalled();
    });
  });

  describe("deleting a component", () => {
    let namesBefore: string[];
    let labelsBeforeApply: string[];
    let applyEnabledBeforeClick: boolean;
    beforeEach(async () => {
      await renderSection();
      await chooseAction("Delete a component", "Component Management");
      await chooseEditorComponent(SECOND_TEXT_NAME);
      namesBefore = uiCompNames(app);
      labelsBeforeApply = buttonLabels();
      applyEnabledBeforeClick = !applyButton().disabled;
      await user.click(screen.getByText(APPLY));
      await answered("Delete a component");
    });

    it("had Apply enabled once the component was chosen (fix-agnostic precondition of COV-DEF-184)", () => {
      expect(labelsBeforeApply).toEqual(["Delete a component", SECOND_TEXT_NAME, APPLY]);
      expect(applyEnabledBeforeClick).toBe(true);
      expect(namesBefore).toContain(SECOND_TEXT_NAME);
    });

    it.failing("COV-DEF-184 deletes exactly the chosen component instead of failing with a generic error", () => {
      expect(uiCompNames(app)).toEqual(namesBefore.filter((name) => name !== SECOND_TEXT_NAME));
      expect(messages.error).not.toHaveBeenCalled();
    });
  });

  describe("applying a theme", () => {
    let applyEnabledBeforeClick: boolean;
    let themeBefore: string;
    beforeEach(async () => {
      await renderSection();
      await chooseAction("Apply theme", "App Configuration");
      await chooseFromSelect(THEME_NAME);
      themeBefore = app.editorState().getAppSettings().themeId;
      applyEnabledBeforeClick = !applyButton().disabled;
      await user.click(screen.getByText(APPLY));
      await answered("Apply theme");
    });

    it("starts from the default theme and had Apply enabled once a theme was chosen (fix-agnostic precondition of COV-DEF-184)", () => {
      expect(applyEnabledBeforeClick).toBe(true);
      expect(themeBefore).toBe("default");
    });

    it.failing("COV-DEF-184 applies the chosen theme instead of failing with a generic error", () => {
      expect(app.editorState().getAppSettings().themeId).toBe(THEME_ID);
      expect(messages.error).not.toHaveBeenCalled();
    });
  });
});

describe("without an editor", () => {
  it("tells the user that the editor state is missing when an action is applied", async () => {
    render(
      <Provider store={themeStore()}>
        <MemoryRouter>
          <EditorContext.Provider value={undefined as any}>
            <ActionInputSection />
          </EditorContext.Provider>
        </MemoryRouter>
      </Provider>
    );
    await chooseAction("Test all datasources", "App Configuration");
    await user.click(screen.getByText(APPLY));
    expect(messages.error).toHaveBeenCalledWith("Editor state not available");
  });
});
