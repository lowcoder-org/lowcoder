import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { PROBE_METHOD, PROBE_PROPERTY_TEXT, PROBE_VIEW_TEST_ID, ProbeWithMethods, ProbeWithoutMethods } from "test/appShell/probeComp.test.helpers";
import { CompPlayground } from "ide/CompPlayground";
import { CanvasContainerID } from "constants/domLocators";
import { EMPTY_APP_DSL, mountAppRoot } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { trans } from "i18n";
import { stubElementSizes, stubMatchMedia } from "test/browser.test.helpers";
import { appShellTest } from "test/appShell/appShell.test.helpers";

beforeEach(() => {
  stubMatchMedia(false);
  stubElementSizes();
});

const LAYOUT = { w: 5, h: 5 };
const PREVIEW_WIDTH_PER_COLUMN = 48;
const PREVIEW_HEIGHT_PER_ROW = 7;
const SET_VALUE = PROBE_METHOD;
const INITIAL = "init";
const BASE = "base-";
const TYPED = "typed-value";

/** The playground inside the providers of a real editor (property sections need them). */
async function renderPlayground(ui: JSX.Element) {
  const app = await mountAppRoot(EMPTY_APP_DSL);
  return render(app.wrap(ui));
}

const textareaOf = () => document.querySelector("textarea") as HTMLTextAreaElement;
const inputOfComp = () => document.querySelector(`#${CanvasContainerID} [data-testid="${PROBE_VIEW_TEST_ID}"]`) as HTMLInputElement;

describe("CompPlayground", () => {
  appShellTest("shows the data, preview, console and property panels of the comp", async () => {
    await renderPlayground(<CompPlayground compFactory={ProbeWithMethods as any} layoutInfo={LAYOUT} initialValue={{ text: INITIAL }} />);

    for (const title of ["data", "preview", "console", "property"]) {
      expect(await screen.findByText(trans(`playground.${title}`))).toBeInTheDocument();
    }
    expect(inputOfComp()).toHaveValue(INITIAL)
    expect(screen.getByText(PROBE_PROPERTY_TEXT)).toBeInTheDocument();
  });

  appShellTest("sizes the preview from the layout info", async () => {
    await renderPlayground(<CompPlayground compFactory={ProbeWithMethods as any} layoutInfo={{ w: 3, h: 4 }} />);

    await screen.findByText(trans("playground.preview"));
    const sized = document.querySelector(`#${CanvasContainerID} > div`) as HTMLElement;
    expect(sized.style.width).toBe(`${3 * PREVIEW_WIDTH_PER_COLUMN}px`);
    expect(sized.style.height).toBe(`${4 * PREVIEW_HEIGHT_PER_ROW}px`);
  });

  appShellTest("lists the data state of the comp in the data panel", async () => {
    await renderPlayground(<CompPlayground compFactory={ProbeWithMethods as any} layoutInfo={LAYOUT} initialValue={{ text: "shown-in-data" }} />);

    await screen.findByText(trans("playground.data"));
    const dataPanel = document.querySelector(".data-panel") as HTMLElement;
    await waitFor(() => expect(within(dataPanel).getByText(/shown-in-data/)).toBeInTheDocument());
  });

  appShellTest("has a button per method, and runs the method with the typed JSON parameters", async () => {
    const user = setupUser();
    await renderPlayground(<CompPlayground compFactory={ProbeWithMethods as any} layoutInfo={LAYOUT} initialValue={{ text: BASE }} />);
    const button = (await screen.findByText(SET_VALUE)).closest("button")!;

    // two arguments: only the first is the suffix of appendText, so the second must not reach the text
    fireEvent.change(textareaOf(), { target: { value: JSON.stringify([TYPED, "second-argument"]) } });
    await user.click(button);

    await waitFor(() => expect(inputOfComp()).toHaveValue(`${BASE}${TYPED}`));
    expect(screen.queryByText(trans("playground.noMethods"))).toBeNull();
  });

  appShellTest("a JSON value that is not an array is the one parameter", async () => {
    const user = setupUser();
    await renderPlayground(<CompPlayground compFactory={ProbeWithMethods as any} layoutInfo={LAYOUT} initialValue={{ text: BASE }} />);
    const button = (await screen.findByText(SET_VALUE)).closest("button")!;

    fireEvent.change(textareaOf(), { target: { value: JSON.stringify(TYPED) } });
    await user.click(button);

    await waitFor(() => expect(inputOfComp()).toHaveValue(`${BASE}${TYPED}`));
  });

  appShellTest("text that is not JSON is the one parameter as written", async () => {
    const user = setupUser();
    await renderPlayground(<CompPlayground compFactory={ProbeWithMethods as any} layoutInfo={LAYOUT} initialValue={{ text: BASE }} />);
    const button = (await screen.findByText(SET_VALUE)).closest("button")!;

    fireEvent.change(textareaOf(), { target: { value: "plain words" } });
    await user.click(button);

    await waitFor(() => expect(inputOfComp()).toHaveValue(`${BASE}plain words`));
  });

  appShellTest("a comp without methods says so and offers no parameter box", async () => {
    await renderPlayground(<CompPlayground compFactory={ProbeWithoutMethods as any} layoutInfo={LAYOUT} />);

    expect(await screen.findByText(trans("playground.noMethods"))).toBeInTheDocument();
    expect(document.querySelector("textarea")).toBeNull();
    expect(screen.queryByText(trans("playground.methodParams"))).toBeNull();
  });

  appShellTest("renders nothing until the comp instance exists", async () => {
    const { container } = await renderPlayground(<CompPlayground compFactory={ProbeWithMethods as any} layoutInfo={LAYOUT} />);

    // the instance is created asynchronously: the very first render has no panels yet
    expect(container.querySelector(".data-panel")).toBeNull();
    await screen.findByText(trans("playground.data"));
  });
});
