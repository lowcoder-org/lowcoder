import { act, screen, waitFor, within } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { FloatButtonComp } from "comps/comps/buttonComp/floatButtonComp";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvent } from "test/displayComps/displayComps.test.helpers";
import { JSONObject } from "util/jsonTypes";

jest.mock("copy-to-clipboard");

const DOUBLE_CLICK_WINDOW_MS = 300;
const buttonsOf = (...buttons: JSONObject[]) => ({ manual: buttons });
const FLOAT_BUTTON = ".ant-float-btn";

describe("FloatButtonComp view", () => {
  it("draws one button when there is a single button and fires its click event", async () => {
    jest.useFakeTimers();
    try {
      const user = setupUser({ fakeTimers: true });
      await renderCompView(
        FloatButtonComp,
        { buttons: buttonsOf({ id: 0, label: "Help", onEvent: [recordedEvent("click", "help")] }) },
        { readOnly: true }
      );
      expect(document.querySelectorAll(FLOAT_BUTTON)).toHaveLength(1);

      await user.click(document.querySelector(FLOAT_BUTTON) as HTMLElement);
      act(() => {
        jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
      });

      expect(firedEvents()).toEqual(["help"]);
    } finally {
      jest.useRealTimers();
    }
  });

  it("draws nothing for a single button that is itself hidden", async () => {
    await renderCompView(FloatButtonComp, { buttons: buttonsOf({ id: 0, label: "Help", hidden: true }) }, { readOnly: true });
    expect(document.querySelector(FLOAT_BUTTON)).toBeNull();
  });

  it("groups several buttons under one trigger and reveals the visible ones on hover", async () => {
    const user = setupUser();
    await renderCompView(
      FloatButtonComp,
      {
        buttons: buttonsOf(
          { id: 0, label: "One" },
          { id: 1, label: "Two", hidden: true },
          { id: 2, label: "Three" }
        ),
      },
      { readOnly: true }
    );
    const group = document.querySelector(".ant-float-btn-group") as HTMLElement;
    expect(group).not.toBeNull();
    expect(group.querySelectorAll(FLOAT_BUTTON)).toHaveLength(1); // only the trigger until the group is hovered

    await user.hover(group);

    await waitFor(() => expect(group.querySelectorAll(FLOAT_BUTTON).length).toBe(3)); // trigger + two visible buttons
  });

  it("uses the dot badge setting for a button's badge", async () => {
    await renderCompView(
      FloatButtonComp,
      { dot: true, buttons: buttonsOf({ id: 0, label: "Help", badge: 3 }) },
      { readOnly: true }
    );
    expect(document.querySelector(".ant-badge-dot")).not.toBeNull();
  });
});

describe("FloatButtonComp model and property view", () => {
  it("exposes its value and sizes itself automatically", async () => {
    const mounted = await mountComp(FloatButtonComp, { value: { defaultValue: "chosen" } });
    expect(mounted.comp().exposingValues.value).toBe("chosen");
    expect(mounted.comp().autoHeight()).toBe(true);
  });

  it("lists every section of the float button panel", async () => {
    await renderPropertyView(FloatButtonComp, {}, { editorModeStatus: "both" });
    [sectionNames.basic, sectionNames.layout, sectionNames.badgeStyle, sectionNames.style].forEach((name) =>
      expect(screen.getAllByText(name).length).toBeGreaterThan(0)
    );
    expect(within(document.body).getAllByText(sectionNames.animationStyle).length).toBeGreaterThan(0);
  });
});
