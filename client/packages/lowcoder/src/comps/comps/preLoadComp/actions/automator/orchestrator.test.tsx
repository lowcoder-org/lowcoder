import { buildAutomatorPayload } from "./orchestrator";
import { ACTIONS_CATALOG } from "./actionsCatalog";
import { AUTOMATOR_COMPONENTS } from "./automatorComponents";
import { buildEditorSnapshot } from "./editorSnapshot";
import { composeSystemMessage } from "./systemPrompt";
import { buildToolDefinitions } from "./toolDefinitions";
import { APP_DSL, BUTTON_NAME, CONTAINER_NAME, INNER_NAME, mountEditor, ROOT_TEXT_NAME, SECOND_TEXT_NAME } from "../../preLoadFixtures.test.helpers";

const HISTORY = [
  { role: "user" as const, content: "build a form" },
  { role: "assistant" as const, content: "done" },
  { role: "user" as const, content: "make the button blue" },
];

describe("buildAutomatorPayload", () => {
  it("puts the composed system message first and the history after it, in order, keeping only role and content", () => {
    const history = HISTORY.map((entry) => ({ ...entry, id: "ignored", createdAt: 1 }));
    const payload = buildAutomatorPayload({ history, editorState: undefined });
    expect(payload.messages).toEqual([{ role: "system", content: payload.system }, ...HISTORY]);
    payload.messages.forEach((message) => expect(Object.keys(message).sort()).toEqual(["content", "role"]));
  });

  it("answers an empty history with the system message alone", () => {
    const payload = buildAutomatorPayload({ history: [], editorState: null });
    expect(payload.messages).toEqual([{ role: "system", content: payload.system }]);
  });

  it("describes an editor that is not there as an empty app", () => {
    const payload = buildAutomatorPayload({ history: [], editorState: undefined });
    expect(payload.context).toEqual(buildEditorSnapshot(undefined));
    expect(payload.context.components).toEqual([]);
    expect(payload.system).toContain('"components": []');
  });

  it("builds the system message from the catalog, the curated components and the live snapshot", async () => {
    const app = await mountEditor(APP_DSL);
    const payload = buildAutomatorPayload({ history: HISTORY, editorState: app.editorState() });
    expect(payload.actionsCatalog).toBe(ACTIONS_CATALOG);
    expect(payload.automatorComponents).toEqual(AUTOMATOR_COMPONENTS);
    expect(payload.context.components.map((component) => component.name).sort()).toEqual(
      // the page's own comps, and the toast hook that every app has
      [BUTTON_NAME, CONTAINER_NAME, INNER_NAME, ROOT_TEXT_NAME, SECOND_TEXT_NAME, "toast"].sort()
    );
    expect(payload.system).toBe(
      composeSystemMessage({ actionsCatalog: ACTIONS_CATALOG, automatorComponents: payload.automatorComponents, editorContext: payload.context })
    );
    // what the model actually reads: the labelled blocks of the message, parsed back
    const blocks = Object.fromEntries(
      [...payload.system.matchAll(/^(ACTIONS_CATALOG|AUTOMATOR_COMPONENTS|EDITOR_CONTEXT):\n```json\n([\s\S]*?)\n```/gm)].map((block) => [block[1], JSON.parse(block[2])])
    );
    expect(blocks.ACTIONS_CATALOG.map((entry: any) => entry.action)).toEqual(expect.arrayContaining(["place_component", "set_style", "publish_app"]));
    expect(blocks.AUTOMATOR_COMPONENTS.map((component: any) => component.type)).toEqual(expect.arrayContaining(["text", "button", "container"]));
    expect(blocks.EDITOR_CONTEXT.components.find((component: any) => component.name === BUTTON_NAME)).toMatchObject({ name: BUTTON_NAME, type: "button" });
    expect(blocks.EDITOR_CONTEXT.components.find((component: any) => component.name === ROOT_TEXT_NAME)).toMatchObject({ name: ROOT_TEXT_NAME, type: "text" });
  });

  it("offers one tool, restricted to the types of the curated components", () => {
    const payload = buildAutomatorPayload({ history: [], editorState: undefined });
    expect(payload.tools).toHaveLength(1);
    expect(payload.tools[0].function.name).toBe("execute_automator_actions");
    expect((payload.tools[0].function.parameters as any).required).toEqual(["explanation", "actions"]);
    expect((payload.tools[0].function.parameters as any).properties.actions.items.required).toEqual(["action"]);
    expect((payload.tools[0].function.parameters as any).properties.actions.items.properties.action.enum).toEqual(
      expect.arrayContaining(["place_component", "set_style", "publish_app"])
    );
    const componentSchema = (payload.tools[0].function.parameters as any).properties.actions.items.properties.component;
    expect(componentSchema.enum).toEqual(AUTOMATOR_COMPONENTS.map((component) => component.type));
    expect(componentSchema.enum).toEqual(expect.arrayContaining(["text", "button", "container", "table"]));
    expect(new Set(componentSchema.enum).size).toBe(componentSchema.enum.length);
    expect(payload.tools).toEqual(buildToolDefinitions(componentSchema.enum));
  });

  it("returns a copy of the curated component list, so a caller cannot change the shared one", () => {
    const payload = buildAutomatorPayload({ history: [], editorState: undefined });
    payload.automatorComponents.pop();
    expect(buildAutomatorPayload({ history: [], editorState: undefined }).automatorComponents).toHaveLength(AUTOMATOR_COMPONENTS.length);
  });
});
