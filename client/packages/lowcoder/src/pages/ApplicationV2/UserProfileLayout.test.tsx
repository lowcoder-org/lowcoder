import "@testing-library/jest-dom";
import { act, screen, waitFor, within } from "@testing-library/react";
import dayjs from "dayjs";
import { trans } from "i18n";
import { AppTypeEnum } from "constants/applicationConstants";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { ALL_APPLICATIONS_URL, USER_PROFILE_URL } from "constants/routesURL";
import { UI_LANGUAGE_KEY } from "util/uiLanguageStorage";
import { restoreLocalStorageItem } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { appMeta, homeTest, homeUser, renderHome, spyHistory, stubLocation, stubXhr } from "test/home/home.test.helpers";
import { UserProfileLayout } from "./UserProfileLayout";
import { UserProfileView } from "./UserProfileView";

const CREATED_MS = Date.UTC(2024, 4, 6, 10, 30, 15);
const OTHER = "bob";
const RELOAD_DELAY_MS = 1000;
const PNG = () => new File([new Uint8Array(10)], "me.png", { type: "image/png" });

const APPS = [
  appMeta({ applicationId: "a1", createBy: "alice" }),
  appMeta({ applicationId: "a2", createBy: "alice" }),
  appMeta({ applicationId: "m1", createBy: "alice", applicationType: AppTypeEnum.Module }),
  appMeta({ applicationId: "a3", createBy: OTHER }),
  appMeta({ applicationId: "m2", createBy: OTHER, applicationType: AppTypeEnum.Module }),
  appMeta({ applicationId: "m3", createBy: OTHER, applicationType: AppTypeEnum.Module }),
  appMeta({ applicationId: "gone", createBy: "alice", applicationStatus: "RECYCLED" }),
];

const profileState = (overrides: Record<string, unknown> = {}) =>
  ({ ui: { application: { applicationList: APPS, ...overrides } } }) as never;

function mountProfile(options: { user?: ReturnType<typeof homeUser>; breadcrumb?: { text: string; path: string }[] } = {}) {
  return renderHome(<UserProfileLayout breadcrumb={options.breadcrumb} />, {
    user: options.user ?? homeUser({ username: "alice", createdTimeMs: CREATED_MS }),
    state: profileState(),
  });
}

const infoCount = (label: string) => {
  const card = screen.getByText(label).closest(".ant-card") as HTMLElement;
  return card.querySelector("[data-target]")?.getAttribute("data-target");
};

describe("UserProfileLayout content", () => {
  homeTest("renders nothing, and loads nothing, before the user has a workspace", () => {
    const { container, actionsOfType } = renderHome(<UserProfileLayout />, { user: homeUser({ currentOrgId: "" }) });
    expect(container.querySelector("h1")).toBeNull();
    expect(actionsOfType(ReduxActionTypes.FETCH_ALL_APPLICATIONS_INIT)).toHaveLength(0);
  });

  homeTest("loads the application list once on mount for the counts", () => {
    const { actionsOfType } = mountProfile();
    expect(actionsOfType(ReduxActionTypes.FETCH_ALL_APPLICATIONS_INIT)).toHaveLength(1);
  });

  homeTest("shows the name, email, id, creation time and workspace of the user", () => {
    mountProfile();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(trans("home.profile"));
    expect(screen.getByRole("heading", { level: 4, name: "alice" })).toBeInTheDocument();
    expect(screen.getByText("alice@example.com")).toBeInTheDocument();
    expect(screen.getByText(`${trans("profile.userId")}: user-1`)).toBeInTheDocument();
    expect(screen.getByText(`${trans("profile.createdAt")}: ${dayjs(CREATED_MS).format("YYYY-MM-DD HH:mm:ss")}`)).toBeInTheDocument();
    expect(screen.getByText(`${trans("profile.currentOrg")}: Org One`)).toBeInTheDocument();
  });

  homeTest("without a picture the avatar shows the initials of the name, with one it shows the picture", () => {
    const { unmount } = mountProfile({ user: homeUser({ username: "alice smith", createdTimeMs: CREATED_MS }) });
    expect(screen.getByText("AS", { selector: ".ant-avatar-string" })).toBeInTheDocument();
    unmount();

    mountProfile({ user: homeUser({ username: "alice", avatarUrl: "/api/avatar/1.png", createdTimeMs: CREATED_MS }) });
    expect(document.querySelector(".ant-avatar img")).toHaveAttribute("src", expect.stringMatching(/\/api\/avatar\/1\.png$/));
  });

  homeTest("counts the own and the shared apps and modules of the user from the normal apps only, and the workspaces", () => {
    mountProfile({ user: homeUser({ username: "alice", createdTimeMs: CREATED_MS, orgs: [{ id: "o1", name: "A" }, { id: "o2", name: "B" }, { id: "o3", name: "C" }] as never }) });
    expect(infoCount(trans("profile.createdApps"))).toBe("2");
    expect(infoCount(trans("profile.createdModules"))).toBe("1");
    expect(infoCount(trans("profile.sharedApps"))).toBe("1");
    expect(infoCount(trans("profile.sharedModules"))).toBe("2");
    expect(infoCount(trans("profile.memberOfOrgs"))).toBe("3");
  });

  homeTest("the API key card is for developers only", () => {
    const { unmount } = mountProfile();
    expect(screen.getByText(trans("profile.apiKeys"))).toBeInTheDocument();
    unmount();

    mountProfile({ user: homeUser({ orgDev: false, createdTimeMs: CREATED_MS }) });
    expect(screen.queryByText(trans("profile.apiKeys"))).not.toBeInTheDocument();
  });

  homeTest("the home breadcrumb and the Show links lead back to the app list, a link to the current page does not navigate", async () => {
    const { push, replace } = spyHistory();
    const user = setupUser();
    mountProfile({ breadcrumb: [{ text: trans("home.profile"), path: USER_PROFILE_URL }] });

    await user.click(screen.getByText(trans("home.home")));
    expect(push).toHaveBeenCalledWith(ALL_APPLICATIONS_URL);
    await user.click(screen.getByText(trans("home.profile"), { selector: ".ant-breadcrumb *" }));
    expect(push).toHaveBeenCalledTimes(2);
    expect(push).toHaveBeenLastCalledWith(USER_PROFILE_URL);

    const shows = screen.getAllByText(trans("home.show"));
    expect(shows).toHaveLength(4);
    await user.click(shows[0]);
    expect(replace).toHaveBeenCalledWith(ALL_APPLICATIONS_URL);
  });

  homeTest("a breadcrumb entry for the page the user is on does not navigate", async () => {
    const { push } = spyHistory();
    const user = setupUser();
    renderHome(<UserProfileLayout breadcrumb={[{ text: "Here", path: "/" }]} />, { user: homeUser({ createdTimeMs: CREATED_MS }), state: profileState() });
    await user.click(screen.getByText("Here"));
    expect(push).not.toHaveBeenCalled();
  });
});

describe("UserProfileLayout name", () => {
  homeTest("a changed name is saved when the field loses focus", async () => {
    const user = setupUser();
    const { actionsOfType } = mountProfile();
    const input = screen.getByPlaceholderText(trans("profile.namePlaceholder"));
    expect(input).toHaveValue("alice");

    await user.clear(input);
    await user.type(input, "Alice B");
    await user.tab();

    await waitFor(() => expect(actionsOfType(ReduxActionTypes.UPDATE_USER_PROFILE)).toHaveLength(1));
    expect(actionsOfType(ReduxActionTypes.UPDATE_USER_PROFILE)[0].payload).toEqual({ name: "Alice B" });
  });

  homeTest("an empty name is refused with a message and nothing is saved", async () => {
    const user = setupUser();
    const { actionsOfType } = mountProfile();
    const input = screen.getByPlaceholderText(trans("profile.namePlaceholder"));

    await user.clear(input);
    await user.tab();

    expect(await screen.findByText(trans("profile.nameCheck"))).toBeInTheDocument();
    expect(actionsOfType(ReduxActionTypes.UPDATE_USER_PROFILE)).toHaveLength(0);
  });
});

describe("UserProfileLayout language", () => {
  homeTest("choosing a language saves it for the account and the browser and reloads the page after a second", async () => {
    restoreLocalStorageItem(UI_LANGUAGE_KEY);
    const reload = jest.fn();
    stubLocation({ reload });
    const user = setupUser();
    const { actionsOfType } = mountProfile();

    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByText("Deutsch", { selector: ".ant-select-item-option-content *" }));

    expect(actionsOfType(ReduxActionTypes.UPDATE_USER_PROFILE)[0].payload).toEqual({ uiLanguage: "de" });
    expect(localStorage.getItem(UI_LANGUAGE_KEY)).toBe("de");
    expect(reload).not.toHaveBeenCalled();
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1), { timeout: RELOAD_DELAY_MS * 3 });
  });
});

describe("UserProfileLayout avatar upload", () => {
  async function upload(file: File) {
    const user = setupUser();
    const rendered = mountProfile();
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, file);
    return rendered;
  }

  homeTest("a PNG is sent with the session, and when the server accepts it the user gets the new picture", async () => {
    const xhr = stubXhr(200);
    const { actionsOfType } = await upload(PNG());

    await waitFor(() => expect(actionsOfType(ReduxActionTypes.UPDATE_USER_PROFILE_SUCCESS)).toHaveLength(1));
    const [sent] = xhr.uploads();
    expect(sent.method).toBe("post");
    expect(sent.url).toMatch(/\/api\/v1\/users\/photo$/);
    expect(sent.withCredentials).toBe(true);
    expect((sent.body as FormData).get("file")).toBeInstanceOf(File);
    expect(actionsOfType(ReduxActionTypes.UPDATE_USER_PROFILE_SUCCESS)[0].payload.avatarUrl).toMatch(/^data:image\/png;base64,/);
    await waitFor(() => expect(document.querySelector(".ant-avatar img")).toHaveAttribute("src", expect.stringMatching(/^data:image\/png/)));
  });

  homeTest("a rejected upload tells the user and keeps the picture", async () => {
    stubXhr(500);
    const { actionsOfType, messages } = await upload(PNG());

    await waitFor(() => expect(messages.error).toHaveBeenCalledWith(trans("profile.uploadError")));
    expect(actionsOfType(ReduxActionTypes.UPDATE_USER_PROFILE_SUCCESS)).toHaveLength(0);
  });

  homeTest("a file that is not a PNG or JPEG is refused before anything is sent", async () => {
    const xhr = stubXhr(200);
    const { actionsOfType, messages } = await upload(new File(["x"], "me.gif", { type: "image/gif" }));

    await waitFor(() => expect(messages.error).toHaveBeenCalledWith(trans("imgUpload.notSupportError", { types: "JPG/PNG" })));
    await act(async () => {});
    expect(xhr.uploads()).toHaveLength(0);
    expect(actionsOfType(ReduxActionTypes.UPDATE_USER_PROFILE_SUCCESS)).toHaveLength(0);
  });
});

describe("UserProfileView", () => {
  homeTest("loads the API keys of a user with a workspace and shows the profile page with its breadcrumb", async () => {
    const { actionsOfType } = renderHome(<UserProfileView />, { user: homeUser({ createdTimeMs: CREATED_MS }), state: profileState() });
    expect(actionsOfType(ReduxActionTypes.FETCH_API_KEYS)).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(trans("home.profile"));
    expect(within(document.querySelector(".ant-breadcrumb") as HTMLElement).getByText(trans("home.profile"))).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe(trans("home.profile")));
  });

  homeTest("shows nothing and loads nothing without a workspace", () => {
    const { container, actionsOfType } = renderHome(<UserProfileView />, { user: homeUser({ currentOrgId: "" }) });
    expect(container.querySelector("h1")).toBeNull();
    expect(actionsOfType(ReduxActionTypes.FETCH_API_KEYS)).toHaveLength(0);
  });
});
