import { act, screen, waitFor, within } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { CommentComp } from "comps/comps/commentComp/commentComp";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";

jest.mock("copy-to-clipboard");

// antd's List reads the viewport through `matchMedia` (a browser boundary jsdom lacks)
beforeEach(() => {
  stubMatchMedia(false);
});

const HOUR_MS = 3600 * 1000;
const DOUBLE_CLICK_WINDOW_MS = 300;
const COMMENTS = [
  { user: { name: "Alice", avatar: "https://img.example/alice.png" }, value: "first note", createdAt: new Date(Date.now() - 3 * HOUR_MS).toISOString() },
  { user: { name: "Bob", displayName: "Bobby" }, value: "second note", createdAt: new Date(Date.now() - 2 * HOUR_MS).toISOString() },
  { user: { name: "张三丰" }, value: "third note", createdAt: "not a date" },
];
const json = (value: unknown) => JSON.stringify(value);
const BASE = {
  value: json(COMMENTS),
  userInfo: json({ name: "Me" }),
  mentionList: json({ "@": ["Carol"], "#": ["#topic"] }),
};
const commentRow = (text: string) => screen.getByText(text).closest(".ant-list-item") as HTMLElement;

describe("CommentComp view", () => {
  it("lists every comment with its author, text and relative time", async () => {
    await renderCompView(CommentComp, BASE);

    const first = within(commentRow("first note"));
    expect(first.getByText("Alice")).toBeInTheDocument();
    expect(first.getByText("3 hours ago")).toBeInTheDocument();
    expect(within(commentRow("second note")).getByText("Bob")).toBeInTheDocument();
  });

  it("says the date is invalid for a comment whose createdAt cannot be parsed", async () => {
    await renderCompView(CommentComp, BASE);
    expect(within(commentRow("third note")).getByText(trans("comment.dateErr"))).toBeInTheDocument();
  });

  it("uses the avatar image when there is one, else the display name, else the first letter, else the last two Chinese characters", async () => {
    await renderCompView(CommentComp, BASE);

    expect(commentRow("first note").querySelector("img")).toHaveAttribute("src", "https://img.example/alice.png");
    expect(commentRow("second note").querySelector(".ant-avatar")).toHaveTextContent("Bobby");
    expect(commentRow("third note").querySelector(".ant-avatar")).toHaveTextContent("三丰");
  });

  it("falls back to the first letter of a latin name without display name or avatar", async () => {
    await renderCompView(CommentComp, { ...BASE, value: json([{ user: { name: "Zed" }, value: "z note", createdAt: COMMENTS[0].createdAt }]) });
    expect(commentRow("z note").querySelector(".ant-avatar")).toHaveTextContent("Z");
  });

  it("puts the comment count into the title: singular for one, 'comments' for several", async () => {
    const many = await renderCompView(CommentComp, { ...BASE, title: "%d comment" });
    expect(screen.getByText("3 comments")).toBeInTheDocument();
    many.unmount();

    await renderCompView(CommentComp, {
      ...BASE,
      title: "%d comment",
      value: json([COMMENTS[0]]),
    });
    expect(screen.getByText("1 comment")).toBeInTheDocument();
  });

  it("draws no header for an empty title", async () => {
    await renderCompView(CommentComp, { ...BASE, title: "" });
    expect(document.querySelector(".ant-list-header")).toBeNull();
  });

  it("starts empty for an empty value string", async () => {
    const rendered = await renderCompView(CommentComp, { ...BASE, value: "" });
    expect(document.querySelectorAll(".ant-list-item")).toHaveLength(0);
    expect(rendered.comp().exposingValues.commentList).toEqual([]);
  });

  it("exposes the comments it shows as commentList", async () => {
    const rendered = await renderCompView(CommentComp, BASE);
    await waitFor(() => expect(rendered.comp().exposingValues.commentList).toEqual(COMMENTS));
  });

  it("fires click for a click on an author name once the double-click window has passed", async () => {
    jest.useFakeTimers();
    try {
      const user = setupUser({ fakeTimers: true });
      await renderCompView(CommentComp, { ...BASE, onEvent: recordedEvents("click") });

      await user.click(screen.getByText("Alice"));
      act(() => {
        jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
      });

      expect(firedEvents()).toEqual(["click"]);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("CommentComp submitting", () => {
  it("keeps the send button disabled until something is typed", async () => {
    const user = setupUser();
    await renderCompView(CommentComp, BASE);
    const send = screen.getByRole("button", { name: trans("comment.buttonText") });
    expect(send).toBeDisabled();

    await user.type(screen.getByPlaceholderText(trans("comment.placeholder")), "hello");

    expect(send).toBeEnabled();
  });

  it("appends the typed comment as the current user, clears the box and fires submit", async () => {
    const user = setupUser();
    const rendered = await renderCompView(CommentComp, { ...BASE, onEvent: recordedEvents("submit") });
    const box = screen.getByPlaceholderText(trans("comment.placeholder"));

    await user.type(box, "my reply");
    await user.click(screen.getByRole("button", { name: trans("comment.buttonText") }));

    expect(await screen.findByText("my reply")).toBeInTheDocument();
    expect(box).toHaveValue("");
    expect(firedEvents()).toEqual(["submit"]);
    await waitFor(() => {
      const exposed = rendered.comp().exposingValues;
      expect(exposed.commentList).toHaveLength(COMMENTS.length + 1);
      expect(exposed.submitedItem).toMatchObject({ user: { name: "Me" }, value: "my reply" });
    });
  });

  it("submits on shift+enter but not on a plain enter", async () => {
    const user = setupUser();
    await renderCompView(CommentComp, { ...BASE, onEvent: recordedEvents("submit") });
    const box = screen.getByPlaceholderText(trans("comment.placeholder"));

    await user.type(box, "quick");
    await user.keyboard("{Enter}");
    expect(firedEvents()).toEqual([]);
    await user.keyboard("{Shift>}{Enter}{/Shift}");

    await waitFor(() => expect(firedEvents()).toEqual(["submit"]));
    expect(await screen.findByText("quick")).toBeInTheDocument();
  });

  it("offers no input or send button when sending is switched off", async () => {
    await renderCompView(CommentComp, { ...BASE, sendCommentAble: false });
    expect(screen.queryByPlaceholderText(trans("comment.placeholder"))).toBeNull();
    expect(screen.queryByRole("button", { name: trans("comment.buttonText") })).toBeNull();
  });

  it("uses the configured button text and placeholder", async () => {
    await renderCompView(CommentComp, { ...BASE, buttonText: "Post it", placeholder: "Say something" });
    expect(screen.getByRole("button", { name: "Post it" })).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Say something")).toBeInTheDocument();
  });
});

describe("CommentComp deleting", () => {
  it("shows no delete icons unless deleting is allowed", async () => {
    await renderCompView(CommentComp, BASE);
    expect(document.querySelectorAll(".anticon-close")).toHaveLength(0);
  });

  it("removes the chosen comment, fires delete and exposes the removed one", async () => {
    const user = setupUser();
    const rendered = await renderCompView(CommentComp, { ...BASE, deleteAble: true, onEvent: recordedEvents("delete") });

    await user.click(within(commentRow("second note")).getByRole("img", { name: "close" }));

    await waitFor(() => expect(screen.queryByText("second note")).toBeNull());
    expect(screen.getByText("first note")).toBeInTheDocument();
    expect(firedEvents()).toEqual(["delete"]);
    await waitFor(() => expect(rendered.comp().exposingValues.deletedItem).toEqual([COMMENTS[1]]));
  });
});

describe("CommentComp mentions", () => {
  it("offers the mention list plus the names already in the thread after typing @, and selecting fires mention", async () => {
    const user = setupUser();
    const rendered = await renderCompView(CommentComp, { ...BASE, onEvent: recordedEvents("mention") });

    await user.type(screen.getByPlaceholderText(trans("comment.placeholder")), "@");
    const options = await screen.findAllByRole("menuitem");
    const names = options.map((option) => option.textContent);
    expect(names).toEqual(expect.arrayContaining(["Carol", "Alice", "Bob"]));

    await user.click(within(document.body).getByRole("menuitem", { name: "Carol" }));

    await waitFor(() => expect(firedEvents()).toEqual(["mention"]));
    await rendered.settle();
    expect(rendered.comp().exposingValues.mentionName).toBe("Carol");
  });

  it("switches to the second prefix list when # is typed", async () => {
    const user = setupUser();
    await renderCompView(CommentComp, BASE);

    await user.type(screen.getByPlaceholderText(trans("comment.placeholder")), "#");

    const options = await screen.findAllByRole("menuitem");
    expect(options.map((option) => option.textContent)).toEqual(["#topic"]);
  });
});

describe("CommentComp model and property view", () => {
  it("exposes its lists and does not size to content", async () => {
    const mounted = await mountComp(CommentComp, BASE);
    expect(mounted.comp().autoHeight()).toBe(false);
    expect(Object.keys(mounted.comp().exposingValues)).toEqual(
      expect.arrayContaining(["commentList", "deletedItem", "submitedItem", "mentionName"])
    );
  });

  it.each([
    { mode: "logic" as const, shown: [sectionNames.data, sectionNames.interaction], hidden: [sectionNames.layout, sectionNames.style] },
    { mode: "layout" as const, shown: [sectionNames.layout, sectionNames.style], hidden: [sectionNames.data, sectionNames.interaction] },
  ])("shows $shown in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(CommentComp, BASE, { editorModeStatus: mode });
    shown.forEach((name) => expect(screen.getAllByText(name).length).toBeGreaterThan(0));
    hidden.forEach((name) => expect(screen.queryByText(name)).toBeNull());
  });

  it("offers the button text editor only while sending is on", async () => {
    const on = await renderPropertyView(CommentComp, BASE, { editorModeStatus: "layout" });
    expect(screen.getByText(trans("comment.buttonTextDec"))).toBeInTheDocument();
    on.view.unmount();

    await renderPropertyView(CommentComp, { ...BASE, sendCommentAble: false }, { editorModeStatus: "layout" });
    expect(screen.queryByText(trans("comment.buttonTextDec"))).toBeNull();
  });
});
