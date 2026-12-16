import { act, screen, waitFor } from "@testing-library/react";
import { AppTypeEnum } from "constants/applicationConstants";
import { PUBLIC_APP_ID } from "constants/publicApp";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { trans } from "i18n";
import history from "util/history";
import { stubMatchMedia } from "test/browser.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { ORG_ID, renderAppPageWithActions, signedInUser, userState } from "test/pagesMisc/pagesMisc.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { HelpDropdown } from "./help";

const HELP_TIMEOUT = 20000;
const VERSION_URL = "/VERSION";
const VERSION_ANSWER = "1.2.3\n";
const DOC_URL = trans("docUrls.docHome");
const CHANGE_LOG_URL = trans("docUrls.changeLog");
const ISSUE_URL = trans("lowcoderUrl.createIssue");
const DISCORD_URL = trans("lowcoderUrl.discord");
const BRANDED_DOC_URL = "https://docs.brand.example/";
const BRANDED_NEWS_URL = "https://news.brand.example/";
const OLD_USER_CREATED_MS = 1000;
const NEW_APP_ID = "tutorial-app";

let windowOpen: jest.SpyInstance;

beforeEach(() => {
  stubMatchMedia(false);
  windowOpen = jest.spyOn(window, "open").mockImplementation(() => null);
  registerRestorer(() => windowOpen.mockRestore());
  history.replace("/start");
  registerRestorer(() => history.replace("/"));
});

type RenderOptions = {
  isEdit?: boolean;
  user?: ReturnType<typeof signedInUser>;
  branding?: Record<string, unknown>;
  publicApp?: boolean;
  showShortcutList?: boolean;
  setShowShortcutList?: jest.Mock;
  version?: unknown;
};

function renderHelp(options: RenderOptions = {}) {
  const api = stubApi({ get: { [VERSION_URL]: options.version ?? VERSION_ANSWER } });
  const user = options.user ?? signedInUser();
  const enterprise = options.branding ? { globalBranding: { config_set: options.branding } } : {};
  const rendered = renderAppPageWithActions(
    <HelpDropdown
      isEdit={options.isEdit ?? true}
      showShortcutList={options.showShortcutList}
      setShowShortcutList={options.setShowShortcutList}
    />,
    {
      preloadedState: userState(user, {
        ui: {
          enterprise,
          application: options.publicApp ? { currentApplication: { applicationId: PUBLIC_APP_ID } } : {},
        },
      } as any),
    }
  );
  return { ...rendered, api, user };
}

async function openMenu(user: ReturnType<typeof setupUser>, container: HTMLElement) {
  const trigger = container.querySelector("svg")?.parentElement as HTMLElement;
  expect(trigger).not.toBeNull();
  await user.click(trigger);
}

const menuLabels = () => Array.from(document.querySelectorAll(".ant-dropdown-menu-item")).map((item) => (item.textContent ?? "").replace(/^\S+\.svg/, ""));

describe("HelpDropdown", () => {
  it(
    "renders nothing outside the editor",
    async () => {
      const { container, api } = renderHelp({ isEdit: false });
      await waitFor(() => expect(api.callsTo("get", VERSION_URL)).toHaveLength(1));
      expect(container.textContent).toBe("");
    },
    HELP_TIMEOUT
  );

  it(
    "lists the help entries of the community edition in the editor",
    async () => {
      const user = setupUser();
      const { container } = renderHelp();

      await openMenu(user, container);

      await screen.findByText(trans("help.docs"));
      const labels = menuLabels();
      expect(labels.slice(0, -1)).toEqual([
        trans("help.docs"),
        trans("help.submitIssue"),
        trans("help.chat"),
        trans("help.editorTutorial"),
        trans("help.update"),
      ]);
    },
    HELP_TIMEOUT
  );

  it(
    "shows the version read from the server together with the commit id",
    async () => {
      const user = setupUser();
      const { container } = renderHelp();

      await openMenu(user, container);

      expect(await screen.findByText(`${trans("help.versionWithColon")}1.2.3-${REACT_APP_COMMIT_ID}`)).toBeInTheDocument();
    },
    HELP_TIMEOUT
  );

  it(
    "keeps the version empty when the server answers something else than text",
    async () => {
      const user = setupUser();
      const { container, api } = renderHelp({ version: { not: "a string" } });
      await waitFor(() => expect(api.callsTo("get", VERSION_URL)).toHaveLength(1));

      await openMenu(user, container);

      expect(await screen.findByText(`${trans("help.versionWithColon")}-${REACT_APP_COMMIT_ID}`)).toBeInTheDocument();
    },
    HELP_TIMEOUT
  );

  it(
    "adds the shortcut list entry only when the editor gives a setter, and shows the list through it",
    async () => {
      const user = setupUser();
      const setShowShortcutList = jest.fn();
      const { container } = renderHelp({ setShowShortcutList });

      await openMenu(user, container);
      await user.click(await screen.findByText(trans("shortcut.shortcutList")));

      expect(setShowShortcutList).toHaveBeenCalledTimes(1);
      expect(setShowShortcutList).toHaveBeenCalledWith(true);
    },
    HELP_TIMEOUT
  );

  it(
    "shows the shortcut popup when asked and closes it through the setter",
    async () => {
      const user = setupUser();
      const setShowShortcutList = jest.fn();
      const { container } = renderHelp({ setShowShortcutList, showShortcutList: true });

      expect(container.querySelector(".shortcutList")).not.toBeNull();
      const headline = screen.getByText(trans("shortcut.shortcutList"));
      await user.click(headline.querySelector("div") as HTMLElement);

      expect(setShowShortcutList).toHaveBeenCalledWith(false);
    },
    HELP_TIMEOUT
  );

  it.each([
    ["docs", "help.docs", DOC_URL],
    ["issue", "help.submitIssue", ISSUE_URL],
    ["discord", "help.chat", DISCORD_URL],
    ["change log", "help.update", CHANGE_LOG_URL],
  ])(
    "opens the %s page in a new window",
    async (_name, labelKey, expectedUrl) => {
      const user = setupUser();
      const { container } = renderHelp();
      await openMenu(user, container);

      await user.click(await screen.findByText(trans(labelKey)));

      expect(windowOpen).toHaveBeenCalledTimes(1);
      expect(windowOpen).toHaveBeenCalledWith(expectedUrl);
    },
    HELP_TIMEOUT
  );

  it(
    "opens the documentation and news links of the branding instead of the defaults",
    async () => {
      const user = setupUser();
      const { container } = renderHelp({
        branding: {
          showDocumentation: true,
          documentationLink: BRANDED_DOC_URL,
          submitIssue: true,
          whatsNew: true,
          whatsNewLink: BRANDED_NEWS_URL,
        },
      });
      await openMenu(user, container);

      await user.click(await screen.findByText(trans("help.docs")));
      await openMenu(user, container);
      await user.click(await screen.findByText(trans("help.update")));

      expect(windowOpen.mock.calls).toEqual([[BRANDED_DOC_URL], [BRANDED_NEWS_URL]]);
    },
    HELP_TIMEOUT
  );

  it(
    "hides the entries the branding switches off",
    async () => {
      const user = setupUser();
      const { container } = renderHelp({ branding: { showDocumentation: false, submitIssue: false, whatsNew: false } });

      await openMenu(user, container);

      await screen.findByText(trans("help.editorTutorial"));
      expect(screen.queryByText(trans("help.docs"))).toBeNull();
      expect(screen.queryByText(trans("help.submitIssue"))).toBeNull();
      expect(screen.queryByText(trans("help.update"))).toBeNull();
    },
    HELP_TIMEOUT
  );

  describe("editor tutorial", () => {
    it(
      "creates the tutorial application in the current organization and opens it with the guide on",
      async () => {
        jest.useFakeTimers({ advanceTimers: true });
        registerRestorer(() => jest.useRealTimers());
        const go = jest.spyOn(history, "go").mockImplementation(() => undefined);
        registerRestorer(() => go.mockRestore());
        const user = setupUser({ fakeTimers: true });
        const { container, actionsOfType } = renderHelp();
        await openMenu(user, container);

        await user.click(await screen.findByText(trans("help.editorTutorial")));

        const created = actionsOfType(ReduxActionTypes.CREATE_APPLICATION_INIT);
        expect(created).toHaveLength(1);
        expect(created[0].payload).toMatchObject({
          applicationName: trans("help.appName"),
          applicationType: AppTypeEnum.Application,
          orgId: ORG_ID,
        });

        act(() => {
          created[0].payload.onSuccess({ applicationInfoView: { applicationId: NEW_APP_ID } });
        });
        expect(history.location.pathname).toBe(`/apps/${NEW_APP_ID}/edit`);
        expect(history.location.state).toEqual({ showNewUserGuide: true });
        expect(go).not.toHaveBeenCalled();
        act(() => {
          jest.runOnlyPendingTimers();
        });
        expect(go).toHaveBeenCalledWith(0);
      },
      HELP_TIMEOUT
    );

    it(
      "creates nothing on the public application",
      async () => {
        const user = setupUser();
        const { container, actionsOfType } = renderHelp({ publicApp: true });
        await openMenu(user, container);

        await user.click(await screen.findByText(trans("help.editorTutorial")));

        expect(actionsOfType(ReduxActionTypes.CREATE_APPLICATION_INIT)).toEqual([]);
      },
      HELP_TIMEOUT
    );
  });

  describe("notice for older users who cannot create applications", () => {
    const oldUser = (overrides = {}) =>
      signedInUser({ orgDev: false, createdTimeMs: OLD_USER_CREATED_MS, userStatus: { newUserGuidance: true, olderUserNonDevPopup: false }, ...overrides });

    it(
      "is shown to a user created before the cut-off date who is no developer",
      () => {
        renderHelp({ user: oldUser() });
        expect(screen.getByText(trans("help.permissionDenyTitle"))).toBeInTheDocument();
        expect(screen.getByText(trans("help.permissionDenyContent"))).toBeInTheDocument();
      },
      HELP_TIMEOUT
    );

    it.each([
      ["a developer", { orgDev: true }],
      ["a user created after the cut-off", { createdTimeMs: Date.UTC(2023, 0, 1) }],
      ["a user who has seen it", { userStatus: { newUserGuidance: true, olderUserNonDevPopup: true } }],
    ])(
      "is not shown to %s",
      (_name, overrides) => {
        renderHelp({ user: oldUser(overrides) });
        expect(screen.queryByText(trans("help.permissionDenyTitle"))).toBeNull();
      },
      HELP_TIMEOUT
    );

    it(
      "is marked as seen and hidden when confirmed",
      async () => {
        const user = setupUser();
        const { actionsOfType } = renderHelp({ user: oldUser() });

        await user.click(screen.getByRole("button", { name: trans("help.onBtnText") }));

        expect(actionsOfType(ReduxActionTypes.MARK_USER_STATUS)).toEqual([
          { type: ReduxActionTypes.MARK_USER_STATUS, payload: { type: "olderUserNonDevPopup", value: true } },
        ]);
        await waitFor(() => expect(screen.queryByText(trans("help.permissionDenyTitle"))).toBeNull());
      },
      HELP_TIMEOUT
    );
  });
});
