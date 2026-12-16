import { StringControl } from "comps/controls/codeControl";
import { stringExposingStateControl } from "comps/controls/codeStateControl";
import { MultiCompBuilder } from "comps/generators";
import { NameConfig, withExposingConfigs } from "comps/generators/withExposing";
import { withMethodExposing } from "comps/generators/withMethodExposing";

// A tiny comp for the IDE tests of phase 29 (CompIde, CompPlayground): a real comp with a view, a property view, exposing
// values and methods, without the code editors of the shipped comps, whose property views take seconds to re-render in jsdom.

export const PROBE_VIEW_TEST_ID = "probe-view";
export const PROBE_SECOND_VIEW_TEST_ID = "probe-second-view";
export const PROBE_SECOND_VIEW_TEXT = "second probe view";
export const PROBE_PROPERTY_TEXT = "probe property panel";
export const PROBE_INITIAL_TEXT = "probe-initial";
export const PROBE_METHOD = "appendText";

const ProbeView = new MultiCompBuilder({ text: stringExposingStateControl("text", PROBE_INITIAL_TEXT) }, (props) => (
  <input data-testid={PROBE_VIEW_TEST_ID} readOnly value={props.text.value} />
))
  .setPropertyViewFn(() => <div>{PROBE_PROPERTY_TEXT}</div>)
  .build();

const ProbeBase = withExposingConfigs(ProbeView, [new NameConfig("text", "the text")]);

/** A comp with one method, `appendText`, next to the `setText` its exposing state brings along. */
export const ProbeWithMethods = withMethodExposing(ProbeBase, [
  {
    method: { name: "appendText", params: [{ name: "suffix", type: "string" }] },
    execute: (comp, values) => {
      comp.children.text.getView().onChange(comp.children.text.getView().value + String(values[0]));
    },
  },
]);

/** A comp that exposes a value but no method: its only child is a plain code control, which has no setter. */
export const ProbeWithoutMethods = withExposingConfigs(
  new MultiCompBuilder({ label: StringControl }, () => <span data-testid={PROBE_SECOND_VIEW_TEST_ID}>{PROBE_SECOND_VIEW_TEXT}</span>)
    .setPropertyViewFn(() => <div>{PROBE_PROPERTY_TEXT}</div>)
    .build(),
  [new NameConfig("label", "the label")]
);
