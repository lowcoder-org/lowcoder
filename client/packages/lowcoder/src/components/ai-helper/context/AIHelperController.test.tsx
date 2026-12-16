import { act, render, screen } from "@testing-library/react";
import { AIHelperProvider, useAIHelper } from "./AIHelperController";
import type { AIHelperApplyAction, AIHelperTarget } from "../types";
import { restoreLocalStorageItem } from "test/teardown.test.helpers";

const STORAGE_KEY = "lc_ai_selected_query";
const TARGET: AIHelperTarget = { id: "field-1", kind: "json" };
const ACTION: AIHelperApplyAction = { id: "x", label: "Apply", value: "{}", mode: "replace" };

let helper: ReturnType<typeof useAIHelper>;

function Probe() {
  helper = useAIHelper();
  return <span data-testid="state">{helper ? `${helper.open ? "open" : "closed"}|${helper.helperQueryName}|${helper.target?.id ?? "-"}` : "no-provider"}</span>;
}

const state = () => screen.getByTestId("state").textContent;

beforeEach(() => {
  restoreLocalStorageItem(STORAGE_KEY);
  localStorage.removeItem(STORAGE_KEY);
});

it("useAIHelper is null outside a provider", () => {
  render(<Probe />);
  expect(state()).toBe("no-provider");
});

describe("[AIHelperProvider]", () => {
  it("starts closed with the stored query name", () => {
    localStorage.setItem(STORAGE_KEY, "savedQuery");
    render(
      <AIHelperProvider>
        <Probe />
      </AIHelperProvider>
    );
    expect(state()).toBe("closed|savedQuery|-");
  });

  it("openHelper opens with the target, applyResult forwards to the callback with that target, closeHelper closes", () => {
    const onApply = jest.fn();
    render(
      <AIHelperProvider>
        <Probe />
      </AIHelperProvider>
    );
    act(() => helper!.openHelper({ target: TARGET, onApply }));
    expect(state()).toBe("open||field-1");

    act(() => helper!.applyResult(ACTION));
    expect(onApply).toHaveBeenCalledWith(ACTION, TARGET);

    act(() => helper!.closeHelper());
    expect(state()).toBe("closed||field-1");
  });

  it("setOpen(false) forgets the apply callback, setOpen(true) keeps it", () => {
    const onApply = jest.fn();
    render(
      <AIHelperProvider>
        <Probe />
      </AIHelperProvider>
    );
    act(() => helper!.openHelper({ target: TARGET, onApply }));
    act(() => helper!.setOpen(true));
    act(() => helper!.applyResult(ACTION));
    expect(onApply).toHaveBeenCalledTimes(1);

    act(() => helper!.setOpen(false));
    act(() => helper!.applyResult(ACTION));
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  it("applyResult does nothing before a target is open, and opening without a callback is harmless", () => {
    render(
      <AIHelperProvider>
        <Probe />
      </AIHelperProvider>
    );
    expect(() => act(() => helper!.applyResult(ACTION))).not.toThrow();
    act(() => helper!.openHelper({ target: TARGET }));
    expect(() => act(() => helper!.applyResult(ACTION))).not.toThrow();
  });

  it("setHelperQueryName stores the name in localStorage and clears it for an empty name", () => {
    render(
      <AIHelperProvider>
        <Probe />
      </AIHelperProvider>
    );
    act(() => helper!.setHelperQueryName("modelQuery"));
    expect(state()).toBe("closed|modelQuery|-");
    expect(localStorage.getItem(STORAGE_KEY)).toBe("modelQuery");

    act(() => helper!.setHelperQueryName(""));
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });
});
