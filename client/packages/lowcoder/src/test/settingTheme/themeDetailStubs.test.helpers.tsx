// Stand-ins for the two heavy collaborators of the theme detail page that are not part of phase 26 (P0c §3.3). A suite uses them with
//   jest.mock("components/ThemeSettingsSelector", () => require("test/settingTheme/themeDetailStubs.test.helpers").selectorModule);
//   jest.mock("base/codeEditor/codeEditor", () => require("test/settingTheme/themeDetailStubs.test.helpers").codeEditorModule);

export const SELECTOR_TEST_ID_PREFIX = "selector-";
export const CHART_EDITOR_TEST_ID = "chart-editor";

type SelectorProps = { themeSettingKey: string; name?: string; configChange: (params: any) => void; [prop: string]: unknown };

/** The change a selector emits when its button is pressed, by `themeSettingKey`; a test sets it before pressing. */
export const selectorChanges: Record<string, Record<string, unknown>> = {};

/**
 * Renders the props the page gave a selector as JSON (everything but the callback) and a button that emits
 * `{ themeSettingKey, ...selectorChanges[key] }` through `configChange`, the way the real selector reports an edit.
 */
function ThemeSettingsSelectorStub(props: SelectorProps) {
  const { configChange, ...shown } = props;
  return (
    <div data-testid={`${SELECTOR_TEST_ID_PREFIX}${props.themeSettingKey}`} data-props={JSON.stringify(shown)}>
      <button onClick={() => configChange({ themeSettingKey: props.themeSettingKey, ...selectorChanges[props.themeSettingKey] })}>
        {`change ${props.themeSettingKey}`}
      </button>
    </div>
  );
}

export const selectorModule = { __esModule: true, default: ThemeSettingsSelectorStub };

/** What the page passes the chart editor, with an input that reports an edit as the real editor does (`value.doc.toString()`). */
function CodeEditorStub(props: { value?: string; onChange?: (value: { doc: { toString(): string } }) => void }) {
  return (
    <textarea
      data-testid={CHART_EDITOR_TEST_ID}
      value={props.value}
      onChange={(event) => {
        const text = event.target.value;
        props.onChange?.({ doc: { toString: () => text } });
      }}
    />
  );
}

export const codeEditorModule = { __esModule: true, CodeEditor: CodeEditorStub };

/** The props the page gave the selector of `key`, as shown by the stub. */
export function selectorProps(container: ParentNode, key: string): Record<string, unknown> {
  const element = container.querySelector(`[data-testid="${SELECTOR_TEST_ID_PREFIX}${key}"]`);
  if (!element) {
    throw new Error(`no selector for ${key}`);
  }
  return JSON.parse(element.getAttribute("data-props")!);
}
