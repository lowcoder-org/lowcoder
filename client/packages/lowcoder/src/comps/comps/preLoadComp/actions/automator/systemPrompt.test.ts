import { AUTOMATOR_SYSTEM_PROMPT, composeSystemMessage } from "./systemPrompt";
import { ACTIONS_CATALOG } from "./actionsCatalog";

const CATALOG = [{ action: "place_component" }];
const COMPONENTS = [{ type: "text" }];
const CONTEXT = { selected: "text1", components: [{ name: "text1" }] };

describe("AUTOMATOR_SYSTEM_PROMPT", () => {
  it("names the tool the model has to call and every action family it may use", () => {
    expect(AUTOMATOR_SYSTEM_PROMPT).toContain("execute_automator_actions");
    for (const action of ["place_component", "nest_component", "delete_query", "set_properties", "set_style", "align_component"]) {
      expect(AUTOMATOR_SYSTEM_PROMPT).toContain(action);
    }
  });

  it("is trimmed", () => {
    expect(AUTOMATOR_SYSTEM_PROMPT).toBe(AUTOMATOR_SYSTEM_PROMPT.trim());
  });

  // an action word: a snake_case word whose last part names what it acts on (so `component_name` and the tool name are not)
  const ACTION_WORD = /\b[a-z]+_(?:component|query|app|properties|style|theme|metadata|setting|css|javascript|handler)\b/g;
  const unsupportedActionWords = (text: string) => {
    const supported = new Set(ACTIONS_CATALOG.map((entry) => entry.action as string));
    return [...new Set(text.match(ACTION_WORD) ?? [])].filter((word) => !supported.has(word));
  };

  it("only mentions actions that the catalog knows", () => {
    expect([...new Set(AUTOMATOR_SYSTEM_PROMPT.match(ACTION_WORD) ?? [])].sort()).toEqual(
      expect.arrayContaining(["align_component", "delete_query", "nest_component", "place_component", "set_properties", "set_style"])
    );
    expect(unsupportedActionWords(AUTOMATOR_SYSTEM_PROMPT)).toEqual([]);
  });

  it("notices an unsupported action in a prompt: the same scan reports a made-up one and passes real ones", () => {
    expect(unsupportedActionWords("Call erase_app, then set_theme and publish_app.")).toEqual(["erase_app"]);
    expect(unsupportedActionWords("Use component_name with set_style.")).toEqual([]);
  });
});

describe("composeSystemMessage", () => {
  const message = composeSystemMessage({ actionsCatalog: CATALOG, automatorComponents: COMPONENTS, editorContext: CONTEXT });

  it("starts with the static prompt", () => {
    expect(message.startsWith(AUTOMATOR_SYSTEM_PROMPT)).toBe(true);
  });

  it("appends the catalog, the components and the editor context as labelled JSON blocks, in that order", () => {
    const blocks = [...message.matchAll(/^(ACTIONS_CATALOG|AUTOMATOR_COMPONENTS|EDITOR_CONTEXT):\n```json\n([\s\S]*?)\n```/gm)];
    expect(blocks.map((block) => block[1])).toEqual(["ACTIONS_CATALOG", "AUTOMATOR_COMPONENTS", "EDITOR_CONTEXT"]);
    expect(blocks.map((block) => JSON.parse(block[2]))).toEqual([CATALOG, COMPONENTS, CONTEXT]);
  });

  it("pretty-prints the JSON with two spaces", () => {
    expect(message).toContain(JSON.stringify(CONTEXT, null, 2));
  });
});
