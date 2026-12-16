import { screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { stubMatchMedia } from "test/browser.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { renderAppPageWithActions, signedInUser, userState } from "test/pagesMisc/pagesMisc.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { showCustomerServicePanel } from "@lowcoder-ee/pages/common/customerService";
import { HelpDropdown } from "./help";

// Entries that exist only in other editions: the intro video (its url is a translation that is empty here) and the
// customer service chat (`customerService` is undefined in the community edition). The two edition points are replaced;
// the unit under test is the help menu that reacts to them.
const INTRO_VIDEO_URL = "https://videos.example.com/overview.mp4";
const CHAT_PANEL_TEXT = "chat panel marker";

jest.mock("i18n", () => {
  const actual = jest.requireActual("i18n");
  return {
    ...actual,
    trans: (key: string, variables?: unknown) =>
      key === "docUrls.introVideo" ? "https://videos.example.com/overview.mp4" : actual.trans(key, variables),
  };
});

jest.mock("@lowcoder-ee/pages/common/customerService", () => ({
  customerService: (onPanelClose?: () => void) => <i data-testid="chat-panel">chat panel marker</i>,
  showCustomerServicePanel: jest.fn(),
  showSwitchOrg: () => false,
  showHelpDropdown: (isEdit: boolean) => isEdit,
}));

const HELP_TIMEOUT = 20000;

beforeEach(() => {
  stubMatchMedia(false);
  stubApi({ get: { "/VERSION": "9.9.9" } });
  const play = jest.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  const pause = jest.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  registerRestorer(() => {
    play.mockRestore();
    pause.mockRestore();
  });
});

function renderHelp() {
  return renderAppPageWithActions(<HelpDropdown isEdit={true} />, { preloadedState: userState(signedInUser()) });
}

async function openMenu(user: ReturnType<typeof setupUser>, container: HTMLElement) {
  await user.click(container.querySelector("svg")?.parentElement as HTMLElement);
}

describe("HelpDropdown in an edition with a video and a chat", () => {
  it(
    "lists the video and the chat entries first",
    async () => {
      const user = setupUser();
      const { container } = renderHelp();
      await openMenu(user, container);

      await screen.findByText(trans("help.videoText"));
      const labels = Array.from(document.querySelectorAll(".ant-dropdown-menu-item")).map((item) => item.textContent ?? "");
      expect(labels[0]).toContain(trans("help.videoText"));
      expect(labels[1]).toContain(CHAT_PANEL_TEXT);
      expect(labels[1]).toContain(trans("help.chat"));
    },
    HELP_TIMEOUT
  );

  it(
    "plays the intro video in a dialog when the video entry is chosen",
    async () => {
      const user = setupUser();
      const { container } = renderHelp();
      expect(document.getElementById("video")).toBeNull();
      await openMenu(user, container);

      await user.click(await screen.findByText(trans("help.videoText")));

      await waitFor(() => expect(document.getElementById("video")).not.toBeNull());
      expect(document.getElementById("video")?.getAttribute("src")).toBe(INTRO_VIDEO_URL);
      expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
    },
    HELP_TIMEOUT
  );

  it(
    "calls the customer service panel function when the chat entry is chosen",
    async () => {
      const user = setupUser();
      const { container } = renderHelp();
      await openMenu(user, container);

      await user.click(await screen.findByTestId("chat-panel"));

      expect(showCustomerServicePanel).toHaveBeenCalledTimes(1);
    },
    HELP_TIMEOUT
  );
});
