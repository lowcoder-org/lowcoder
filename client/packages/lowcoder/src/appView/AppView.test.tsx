import { act, render, screen, waitFor } from "@testing-library/react";
import { CompActionTypes, triggerModuleEventAction } from "lowcoder-core";
import type { RootComp } from "comps/comps/rootComp";
import { AppView } from "appView/AppView";
import {
  APP_DSL,
  APP_ID,
  EVENT_NAME,
  eventually,
  INPUT_COMP_VALUE,
  INPUT_DEFAULT,
  INPUT_GIVEN,
  INPUT_NAME,
  MODULE_DSL,
  moduleOutputsOf,
  OUTPUT_NAME,
  prepareAppRendering,
} from "test/appShell/appView.test.helpers";
import { trans } from "i18n";
import { APP_SHELL_TEST_TIMEOUT_MS, appShellFailing, appShellTest } from "test/appShell/appShell.test.helpers";

// the app view renders inside the production store; the singleton of the test store keeps sagas away
jest.mock("redux/store/store", () => require("test/pageHarness.test.helpers").createSingletonStoreModule());

beforeEach(() => {
  prepareAppRendering();
});

const INPUT_SECOND = "second-text";
const MODULE_WITH_EVENT_MESSAGE_DSL = {
  ...MODULE_DSL,
  ui: { ...MODULE_DSL.ui, comp: { ...MODULE_DSL.ui.comp, events: { list: [{ name: EVENT_NAME, description: "" }], enableEventTestMessage: true } } },
};

describe("AppView", () => {
  appShellTest("renders the application it is given, read only", async () => {
    render(<AppView appId={APP_ID} dsl={APP_DSL} moduleDsl={{}} />);

    const input = await screen.findByDisplayValue(INPUT_COMP_VALUE);
    console.log("[AppView] rendered input", input.tagName);
    expect(input).toBeInTheDocument();
  });

  appShellTest("renders an application when no module definitions are given", async () => {
    render(<AppView appId={APP_ID} dsl={APP_DSL} moduleDsl={undefined} />);

    expect(await screen.findByDisplayValue(INPUT_COMP_VALUE)).toBeInTheDocument();
  });

  appShellTest("reports the loaded comp, and the comp of the module it shows", async () => {
    const onCompChange = jest.fn();
    render(<AppView appId={APP_ID} dsl={MODULE_DSL} moduleDsl={{}} onCompChange={onCompChange} />);

    await waitFor(() => expect(onCompChange.mock.calls.some(([comp]) => comp !== null)).toBe(true));
    const comp = onCompChange.mock.calls.map(([c]) => c).filter(Boolean).pop() as RootComp;
    expect(moduleOutputsOf(comp)).toEqual({ [OUTPUT_NAME]: INPUT_DEFAULT });
  });

  appShellTest("writes new module inputs into a module that is already loaded", async () => {
    const onCompChange = jest.fn();
    const latestComp = () => onCompChange.mock.calls.map(([c]) => c).filter(Boolean).pop() as RootComp | undefined;
    // the SDK passes the plain value of each input by name, whatever the prop type says
    const view = (inputs?: Record<string, string>) => (
      <AppView appId={APP_ID} dsl={MODULE_DSL} moduleDsl={{}} moduleInputs={inputs as any} onCompChange={onCompChange} />
    );
    const { rerender } = render(view());
    await waitFor(() => expect(moduleOutputsOf(latestComp() ?? null)).toEqual({ [OUTPUT_NAME]: INPUT_DEFAULT }));

    rerender(view({ [INPUT_NAME]: INPUT_GIVEN }));
    await waitFor(() => expect(moduleOutputsOf(latestComp() ?? null)).toEqual({ [OUTPUT_NAME]: INPUT_GIVEN }));

    rerender(view({ [INPUT_NAME]: INPUT_SECOND }));
    await waitFor(() => expect(moduleOutputsOf(latestComp() ?? null)).toEqual({ [OUTPUT_NAME]: INPUT_SECOND }));
  });

  appShellTest("applies the inputs the module names and ignores the others", async () => {
    const onCompChange = jest.fn();
    const latestComp = () => onCompChange.mock.calls.map(([c]) => c).filter(Boolean).pop() as RootComp | undefined;
    const view = (inputs?: Record<string, string>) => (
      <AppView appId={APP_ID} dsl={MODULE_DSL} moduleDsl={{}} moduleInputs={inputs as any} onCompChange={onCompChange} />
    );
    const { rerender } = render(view());
    await waitFor(() => expect(moduleOutputsOf(latestComp() ?? null)).toEqual({ [OUTPUT_NAME]: INPUT_DEFAULT }));

    // an input nobody named changes nothing
    rerender(view({ other: "x" }));
    await act(async () => undefined);
    expect(moduleOutputsOf(latestComp() ?? null)).toEqual({ [OUTPUT_NAME]: INPUT_DEFAULT });

    // the named one changes, next to an unknown one
    rerender(view({ other: "x", [INPUT_NAME]: INPUT_GIVEN }));
    await waitFor(() => expect(moduleOutputsOf(latestComp() ?? null)).toEqual({ [OUTPUT_NAME]: INPUT_GIVEN }));
  });

  appShellTest("sends a module event to the handler and does not reduce it", async () => {
    const onModuleEventTriggered = jest.fn();
    const onCompChange = jest.fn();
    render(
      <AppView
        appId={APP_ID}
        dsl={MODULE_WITH_EVENT_MESSAGE_DSL}
        moduleDsl={{}}
        onCompChange={onCompChange}
        onModuleEventTriggered={onModuleEventTriggered}
      />
    );
    const comp = await eventually(() => onCompChange.mock.calls.map(([c]) => c).filter(Boolean).pop() as RootComp | undefined);

    act(() => {
      comp.dispatch(triggerModuleEventAction(EVENT_NAME));
    });

    expect(CompActionTypes.TRIGGER_MODULE_EVENT).toBeDefined();
    expect(onModuleEventTriggered).toHaveBeenCalledTimes(1);
    expect(onModuleEventTriggered).toHaveBeenCalledWith(EVENT_NAME);
    // a reduced trigger action shows the test message of the module (the module has it switched on; moduleLayoutComp.test.tsx
    // shows the message when the action is reduced): nothing is shown, so the action was held back
    await act(async () => undefined);
    expect(screen.queryByText(trans("module.eventTriggered", { name: EVENT_NAME }))).toBeNull();
  });
});

describe("AppView with module inputs given at the first render", () => {
  const onCompChange = jest.fn();
  const latestComp = () => onCompChange.mock.calls.map(([c]) => c).filter(Boolean).pop() as RootComp | undefined;

  beforeEach(async () => {
    onCompChange.mockClear();
    render(
      <AppView
        appId={APP_ID}
        dsl={MODULE_DSL}
        moduleDsl={{}}
        moduleInputs={{ [INPUT_NAME]: INPUT_GIVEN } as any}
        onCompChange={onCompChange}
      />
    );
    // the module is loaded and exposes its output before any assertion (the same fix-agnostic precondition as the test below)
    await waitFor(() => expect(Object.keys(moduleOutputsOf(latestComp() ?? null) ?? {})).toEqual([OUTPUT_NAME]));
  }, APP_SHELL_TEST_TIMEOUT_MS);

  // fix-agnostic: holds before and after the defect below is fixed
  test("the module is loaded and exposes its output", () => {
    expect(Object.keys(moduleOutputsOf(latestComp() ?? null) ?? {})).toEqual([OUTPUT_NAME]);
  });

  // COV-DEF-726: AppView drops module inputs received before its comp is ready (plans/coverage-defects.md)
  appShellFailing("COV-DEF-726 applies module inputs that were given before the comp was ready", async () => {
    await waitFor(() => expect(moduleOutputsOf(latestComp() ?? null)).toEqual({ [OUTPUT_NAME]: INPUT_GIVEN }), { timeout: 1500 });
  });
});
