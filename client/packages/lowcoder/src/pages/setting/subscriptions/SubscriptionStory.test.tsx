import { act, screen } from "@testing-library/react";
import { trans } from "i18n";
import { stubMatchMedia } from "test/browser.test.helpers";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";
import { renderSettingPage, SETTING_TIMEOUT_MS } from "test/settingAdmin/settingAdmin.test.helpers";
import { SubscriptionStory } from "./SubscriptionStory";

const ACTION_TEXT = "Start now";

beforeEach(() => {
  stubMatchMedia(false);
});

// the AI story draws the demo, which reads the branding from the store
const renderStory = (ai: boolean) => renderSettingPage(<SubscriptionStory ai={ai} action={<button>{ACTION_TEXT}</button>} />);

describe("SubscriptionStory", () => {
  it(
    "tells the support story with its steps and shows the given action, without the AI demo",
    () => {
      const { container } = renderStory(false);

      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Keep building.");
      expect(screen.getByText("Share what’s in the way")).toBeInTheDocument();
      expect(screen.getByText("Spend less time stuck")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: ACTION_TEXT })).toBeInTheDocument();
      expect(container.querySelector("details")).toBeNull();
      expect(container.querySelectorAll(".story-benefits article")).toHaveLength(3);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "tells the AI story with the translated texts, the demo and the video that stays closed",
    () => {
      const { container } = renderStory(true);

      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(trans("automator.subscription.title"));
      expect(screen.getByText(trans("automator.subscription.lead"))).toBeInTheDocument();
      expect(screen.getByText(trans("automator.subscription.draftTitle"))).toBeInTheDocument();
      expect(screen.getByText(trans("automator.subscription.controlText"))).toBeInTheDocument();
      expect(screen.getByRole("button", { name: ACTION_TEXT })).toBeInTheDocument();
      const details = container.querySelector("details")!;
      expect(details.open).toBe(false);
      expect(details.querySelector("video")).toHaveAttribute("preload", "none");
      expect(screen.getByText(trans("automator.subscription.watchDemo"))).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  describe("with #demo in the address", () => {
    let scrolled: jest.Mock;
    beforeEach(() => {
      scrolled = jest.fn();
      restoreProperty(Element.prototype, "scrollIntoView", Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView"));
      Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, writable: true, value: scrolled });
      const previousHash = window.location.hash;
      registerRestorer(() => {
        // replaceState restores the url without adding a history entry (assigning the hash would)
        window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}${previousHash}`);
      });
      window.location.hash = "#demo";
    });

    it(
      "opens the demo and scrolls it into view for the AI story",
      () => {
        const { container } = renderStory(true);

        expect(container.querySelector("details")!.open).toBe(true);
        expect(scrolled).toHaveBeenCalledWith({ block: "start" });
      },
      SETTING_TIMEOUT_MS
    );

    it(
      "leaves the support story alone",
      () => {
        const { container } = renderStory(false);

        expect(container.querySelector("details")).toBeNull();
        expect(scrolled).not.toHaveBeenCalled();
      },
      SETTING_TIMEOUT_MS
    );
  });

  it(
    "keeps the demo closed without the hash",
    () => {
      const { container } = renderStory(true);

      act(() => undefined);
      expect(container.querySelector("details")!.open).toBe(false);
    },
    SETTING_TIMEOUT_MS
  );
});
