import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Suspense } from "react";
import { Route } from "react-router-dom";
import { SUPPORT_DETAIL, SUPPORT_URL } from "constants/routesURL";
import { trans } from "i18n";
import { addComment, getTicket, updateTicketDescription, uploadAttachment } from "@lowcoder-ee/api/supportApi";
import history from "util/history";
import { stubMatchMedia } from "test/browser.test.helpers";
import { renderAppPageWithActions, signedInUser, userState } from "test/pagesMisc/pagesMisc.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import SupportDetailDefault, { SupportDetail } from "./supportDetail";

// The support api talks to its own axios instance: the page is tested against the module functions (plan p15 §8 item 10).
jest.mock("@lowcoder-ee/api/supportApi", () => ({
  getTicket: jest.fn(),
  updateTicketDescription: jest.fn(),
  addComment: jest.fn(),
  uploadAttachment: jest.fn(),
}));

// The rich text editor is a third party widget that needs a real browser selection API: a textarea with its props stands in.
jest.mock("react-quill-new", () => ({
  __esModule: true,
  default: (props: { value: string; onChange: (value: string) => void }) => (
    <textarea data-testid="rich-editor" value={props.value} onChange={(e) => props.onChange(e.target.value)} />
  ),
}));

const DETAIL_TIMEOUT = 20000;
const TICKET_ID = "LC-42";
const ROUTE = `${SUPPORT_URL}/details/${TICKET_ID}`;
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const SUPPORT_ACCOUNT_ID = "712020:a25c863c-bd24-456e-aa3f-2335c18e0235";

const status = (name: string, colorName = "blue-gray") => ({ name, statusCategory: { colorName } });

const buildTicket = (fields: Record<string, unknown> = {}) => ({
  key: TICKET_ID,
  fields: {
    summary: "Printer on fire",
    status: status("In Progress", "yellow"),
    priority: { name: "High", iconUrl: "https://icons.example.com/high.png" },
    assignee: { displayName: "Agent Smith", timeZone: "Europe/Berlin", avatarUrls: { "48x48": "https://img.example.com/agent.png" } },
    created: "2026-03-01T10:00:00.000+0100",
    updated: "2026-03-02T11:30:00.000+0100",
    description: "Please fix *urgently*",
    subtasks: [],
    attachment: [],
    comment: { total: 0, comments: [] },
    ...fields,
  },
});

const getTicketMock = getTicket as jest.Mock;
const updateMock = updateTicketDescription as jest.Mock;
const addCommentMock = addComment as jest.Mock;
const uploadMock = uploadAttachment as jest.Mock;

beforeEach(() => {
  stubMatchMedia(false);
  getTicketMock.mockResolvedValue([buildTicket()]);
  history.replace("/start");
  registerRestorer(() => history.replace("/"));
  const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
  registerRestorer(() => consoleError.mockRestore());
});

function renderDetail() {
  // the page lazy loads the editor and has no Suspense of its own: the app shell provides one
  return renderAppPageWithActions(
    <Suspense fallback={null}>
      <Route path={SUPPORT_DETAIL} component={SupportDetail} />
    </Suspense>,
    {
      route: ROUTE,
      preloadedState: userState(signedInUser()),
    }
  );
}

const descriptionEditor = () => screen.getByTestId("rich-editor") as HTMLTextAreaElement;

async function openEditor(user: ReturnType<typeof setupUser>) {
  await user.click(await screen.findByRole("button", { name: trans("support.edit") }));
  return (await screen.findByTestId("rich-editor")) as HTMLTextAreaElement;
}

describe("SupportDetail", () => {
  it(
    "is the default export too",
    () => {
      expect(SupportDetailDefault).toBe(SupportDetail);
    },
    DETAIL_TIMEOUT
  );

  it(
    "shows a skeleton while the ticket loads and asks for the ticket of the route",
    async () => {
      const { container } = renderDetail();
      expect(container.querySelector(".ant-skeleton")).not.toBeNull();

      expect(await screen.findAllByText("Printer on fire")).not.toHaveLength(0);
      expect(getTicketMock).toHaveBeenCalledTimes(1);
      expect(getTicketMock).toHaveBeenCalledWith(TICKET_ID);
      expect(container.querySelector(".ant-skeleton")).toBeNull();
    },
    DETAIL_TIMEOUT
  );

  it(
    "shows the fields of the ticket",
    async () => {
      renderDetail();

      await screen.findAllByText("Printer on fire");
      expect(screen.getByText("In Progress")).toBeInTheDocument();
      expect(screen.getByText("High")).toBeInTheDocument();
      expect(screen.getByAltText("priority-icon")).toHaveAttribute("src", "https://icons.example.com/high.png");
      expect(screen.getByText("Agent Smith")).toBeInTheDocument();
      expect(screen.getByText("(Europe/Berlin)")).toBeInTheDocument();
      expect(screen.getByText(trans("support.status"))).toBeInTheDocument();
    },
    DETAIL_TIMEOUT
  );

  it(
    "goes back to the support overview from the breadcrumb",
    async () => {
      const user = setupUser();
      renderDetail();
      await screen.findAllByText("Printer on fire");

      await user.click(screen.getByText(trans("support.supportTitle")));

      expect(history.location.pathname).toBe(SUPPORT_URL);
    },
    DETAIL_TIMEOUT
  );

  describe("without a ticket", () => {
    it(
      "says that the ticket was not found when the server answers nothing",
      async () => {
        getTicketMock.mockResolvedValue(null);
        renderDetail();

        expect(await screen.findByText(`Error: ${trans("support.ticketNotFound")}`)).toBeInTheDocument();
      },
      DETAIL_TIMEOUT
    );

    it(
      "says that the ticket was not found when the server answers several tickets",
      async () => {
        getTicketMock.mockResolvedValue([buildTicket(), buildTicket()]);
        renderDetail();

        expect(await screen.findByText(`Error: ${trans("support.ticketNotFound")}`)).toBeInTheDocument();
      },
      DETAIL_TIMEOUT
    );

    it(
      "says that loading failed and leads back to the overview",
      async () => {
        getTicketMock.mockRejectedValue(new Error("network"));
        const user = setupUser();
        renderDetail();

        expect(await screen.findByText(`Error: ${trans("support.ticketFetchError")}`)).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: trans("support.goBack") }));

        expect(history.location.pathname).toBe(SUPPORT_URL);
      },
      DETAIL_TIMEOUT
    );
  });

  describe("description", () => {
    it(
      "shows the description converted from Jira markup in the editor",
      async () => {
        getTicketMock.mockResolvedValue([buildTicket({ description: "intro\n* one\n* two\nplain *bold* text" })]);
        const user = setupUser();
        renderDetail();
        await screen.findAllByText("Printer on fire");

        await openEditor(user);

        expect(descriptionEditor().value).toBe("intro<ul><li>one</li><li>two</li></ul><br>plain <strong>bold</strong> text");
      },
      DETAIL_TIMEOUT
    );

    it(
      "converts a heading line and the text after it",
      async () => {
        getTicketMock.mockResolvedValue([buildTicket({ description: "h2. Title\nbody _slanted_" })]);
        const user = setupUser();
        renderDetail();
        await screen.findAllByText("Printer on fire");

        await openEditor(user);

        expect(descriptionEditor().value).toBe("<h2>Title</h2><br>body <em>slanted</em>");
      },
      DETAIL_TIMEOUT
    );

    describe("with a list right after a heading", () => {
      beforeEach(async () => {
        getTicketMock.mockResolvedValue([buildTicket({ description: "h1. Title\n* one\n* two" })]);
        const user = setupUser();
        renderDetail();
        await screen.findAllByText("Printer on fire");
        await openEditor(user);
      });

      it(
        "(precondition) opens the editor with the heading and the list items",
        () => {
          expect(descriptionEditor().value).toContain("Title");
          expect(descriptionEditor().value).toContain("<li>one</li><li>two</li>");
          expect(descriptionEditor().value).toMatch(/<h1>Title/);
        },
        DETAIL_TIMEOUT
      );

      // COV-DEF-382: the list regex eats the newline after the heading, so the heading regex runs on into the list and wraps it in <h1> (plans/coverage-defects.md)
      it.failing(
        "COV-DEF-382 closes the heading before the list",
        () => {
          expect(descriptionEditor().value).toContain("<h1>Title</h1>");
        },
        DETAIL_TIMEOUT
      );
    });

    it(
      "shows a placeholder for a ticket without a description",
      async () => {
        getTicketMock.mockResolvedValue([buildTicket({ description: null })]);
        renderDetail();

        expect(await screen.findByText(trans("support.noDescription"))).toBeInTheDocument();
      },
      DETAIL_TIMEOUT
    );

    it(
      "saves the edited description as Jira markup, reports it and leaves the editor",
      async () => {
        updateMock.mockResolvedValue([{}]);
        const user = setupUser();
        renderDetail();
        await screen.findAllByText("Printer on fire");
        await openEditor(user);

        fireEvent.change(descriptionEditor(), {
          target: { value: "<h1>Head</h1><p>New <strong>text</strong></p><ol><li>one</li><li>two</li></ol>" },
        });
        await user.click(screen.getByRole("button", { name: trans("support.save") }));

        await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(1));
        expect(updateMock).toHaveBeenCalledWith(TICKET_ID, "h1. HeadNew *text*\n# one\n# two");
        expect(await screen.findByText(trans("support.ticketDescriptionUpdated"))).toBeInTheDocument();
        await waitFor(() => expect(screen.queryByTestId("rich-editor")).toBeNull());
      },
      DETAIL_TIMEOUT
    );

    it(
      "reports a failed save and stays in the editor with the text",
      async () => {
        updateMock.mockRejectedValue(new Error("network"));
        const user = setupUser();
        renderDetail();
        await screen.findAllByText("Printer on fire");
        await openEditor(user);
        fireEvent.change(descriptionEditor(), { target: { value: "<p>edited</p>" } });

        await user.click(screen.getByRole("button", { name: trans("support.save") }));

        expect(await screen.findByText(trans("support.ticketDescriptionUpdateFailed"))).toBeInTheDocument();
        expect(descriptionEditor().value).toBe("<p>edited</p>");
      },
      DETAIL_TIMEOUT
    );

    it(
      "leaves the editor without saving when cancelled",
      async () => {
        const user = setupUser();
        renderDetail();
        await screen.findAllByText("Printer on fire");
        await openEditor(user);

        await user.click(screen.getByRole("button", { name: trans("support.cancel") }));

        expect(screen.queryByTestId("rich-editor")).toBeNull();
        expect(updateMock).not.toHaveBeenCalled();
      },
      DETAIL_TIMEOUT
    );

    describe("with an underscore inside a word", () => {
      beforeEach(async () => {
        getTicketMock.mockResolvedValue([buildTicket({ description: "restart my_var_name now" })]);
        const user = setupUser();
        renderDetail();
        await screen.findAllByText("Printer on fire");
        await openEditor(user);
      });

      it(
        "(precondition) opens the editor with the words of the description",
        () => {
          expect(descriptionEditor().value).toMatch(/my.*var.*name/);
          expect(descriptionEditor().value).toContain("restart");
          expect(descriptionEditor().value).toContain("now");
        },
        DETAIL_TIMEOUT
      );

      // COV-DEF-381: convertJiraToHtml turns the underscores of a word like my_var_name into italics (plans/coverage-defects.md)
      it.failing(
        "COV-DEF-381 keeps an identifier with underscores as it is",
        () => {
          expect(descriptionEditor().value).toBe("restart my_var_name now");
        },
        DETAIL_TIMEOUT
      );
    });
  });

  describe("subtasks", () => {
    const subtask = (key: string, statusName: string) => ({ key, fields: { summary: `Do ${key}`, status: status(statusName, "green") } });

    it(
      "lists the subtasks and shows the share of the done ones as progress",
      async () => {
        getTicketMock.mockResolvedValue([buildTicket({ subtasks: [subtask("S-1", "Done"), subtask("S-2", "To Do"), subtask("S-3", "DONE"), subtask("S-4", "In Progress")] })]);
        const { container } = renderDetail();

        expect(await screen.findByText("S-1, Do S-1")).toBeInTheDocument();
        expect(screen.getByText("S-4, Do S-4")).toBeInTheDocument();
        expect(screen.getByText(trans("support.subtasksProgress"))).toBeInTheDocument();
        expect(container.querySelector(".ant-progress-text")).toHaveTextContent("50%");
      },
      DETAIL_TIMEOUT
    );

    it(
      "shows no subtask sections without subtasks",
      async () => {
        renderDetail();
        await screen.findAllByText("Printer on fire");
        expect(screen.queryByText(trans("support.subtasks"))).toBeNull();
        expect(screen.queryByText(trans("support.subtasksProgress"))).toBeNull();
      },
      DETAIL_TIMEOUT
    );
  });

  describe("attachments", () => {
    const attachment = (mimeType: string, filename: string) => ({
      filename,
      mimeType,
      size: 2048,
      created: "2026-03-01T10:00:00.000+0100",
      content: `https://files.example.com/${filename}`,
    });

    it(
      "renders an image, a video and a pdf attachment each in its own way",
      async () => {
        getTicketMock.mockResolvedValue([
          buildTicket({ attachment: [attachment("image/png", "shot.png"), attachment("video/mp4", "clip.mp4"), attachment("application/pdf", "doc.pdf"), attachment("text/plain", "notes.txt")] }),
        ]);
        const { container } = renderDetail();

        expect(await screen.findByText("shot.png")).toBeInTheDocument();
        expect(screen.getByAltText("shot.png")).toHaveAttribute("src", "https://files.example.com/shot.png");
        expect(container.querySelector("video source")).toHaveAttribute("src", "https://files.example.com/clip.mp4");
        expect(screen.getByRole("link", { name: "View PDF" })).toHaveAttribute("href", "https://files.example.com/doc.pdf");
        expect(screen.getByText("notes.txt")).toBeInTheDocument();
        expect(screen.getAllByText(/2\.00 KB/)).toHaveLength(4);
      },
      DETAIL_TIMEOUT
    );
  });

  describe("comments", () => {
    const comment = (accountId: string, displayName: string, body: string, attachments?: unknown[]) => ({
      author: { accountId, displayName, avatarUrls: { "48x48": `https://img.example.com/${displayName}.png` } },
      created: "2026-03-03T08:00:00.000+0100",
      body,
      attachments,
    });

    it(
      "lists the comments with their authors and attachments",
      async () => {
        getTicketMock.mockResolvedValue([
          buildTicket({
            comment: {
              total: 2,
              comments: [
                comment("other-account", "Jane Doe", "first comment"),
                comment("another-account", "John Roe", "second comment", [
                  { filename: "log.png", mimeType: "image/png", size: 1024, created: "2026-03-03T08:00:00.000+0100", content: "https://files.example.com/log.png" },
                ]),
              ],
            },
          }),
        ]);
        renderDetail();

        expect(await screen.findByText("Jane Doe")).toBeInTheDocument();
        expect(screen.getByText("first comment")).toBeInTheDocument();
        expect(screen.getByText("John Roe")).toBeInTheDocument();
        expect(screen.getByText("second comment")).toBeInTheDocument();
        expect(screen.getByAltText("log.png")).toBeInTheDocument();
        expect(screen.getByText(trans("support.comments"))).toBeInTheDocument();
      },
      DETAIL_TIMEOUT
    );

    it(
      "shows a comment of the support account as the user's own",
      async () => {
        getTicketMock.mockResolvedValue([buildTicket({ comment: { total: 1, comments: [comment(SUPPORT_ACCOUNT_ID, "Support Bot", "from me")] } })]);
        renderDetail();

        expect(await screen.findByText(trans("support.selfUser"))).toBeInTheDocument();
        expect(screen.queryByText("Support Bot")).toBeNull();
      },
      DETAIL_TIMEOUT
    );

    it(
      "shows no comments section without comments",
      async () => {
        renderDetail();
        await screen.findAllByText("Printer on fire");
        expect(screen.queryByText(trans("support.comments"))).toBeNull();
      },
      DETAIL_TIMEOUT
    );

    it(
      "warns about an empty comment and sends nothing",
      async () => {
        const user = setupUser();
        renderDetail();
        await screen.findAllByText("Printer on fire");

        await user.type(screen.getByPlaceholderText(trans("support.writeComment")), "   ");
        await user.click(screen.getByRole("button", { name: trans("support.submitComment") }));

        expect(await screen.findByText(trans("support.ticketCommentEmpty"))).toBeInTheDocument();
        expect(addCommentMock).not.toHaveBeenCalled();
      },
      DETAIL_TIMEOUT
    );

    it(
      "adds the comment, clears the field and loads the ticket again",
      async () => {
        addCommentMock.mockResolvedValue([{}]);
        const user = setupUser();
        renderDetail();
        await screen.findAllByText("Printer on fire");
        const field = screen.getByPlaceholderText(trans("support.writeComment"));
        await user.type(field, "Thanks a lot");

        await user.click(screen.getByRole("button", { name: trans("support.submitComment") }));

        await waitFor(() => expect(addCommentMock).toHaveBeenCalledWith(TICKET_ID, "Thanks a lot"));
        expect(await screen.findByText(trans("support.ticketCommentAdded"))).toBeInTheDocument();
        await waitFor(() => expect(getTicketMock).toHaveBeenCalledTimes(2));
        expect(field).toHaveValue("");
      },
      DETAIL_TIMEOUT
    );

    it(
      "keeps the text and reports an error when adding fails",
      async () => {
        addCommentMock.mockRejectedValue(new Error("network"));
        const user = setupUser();
        renderDetail();
        await screen.findAllByText("Printer on fire");
        const field = screen.getByPlaceholderText(trans("support.writeComment"));
        await user.type(field, "Thanks a lot");

        await user.click(screen.getByRole("button", { name: trans("support.submitComment") }));

        expect(await screen.findByText(trans("support.ticketCommentFailed"))).toBeInTheDocument();
        expect(field).toHaveValue("Thanks a lot");
        expect(getTicketMock).toHaveBeenCalledTimes(1);
      },
      DETAIL_TIMEOUT
    );
  });

  describe("upload", () => {
    const fileInput = (container: HTMLElement) => container.querySelector('input[type="file"]') as HTMLInputElement;
    const uploadButton = () => screen.getByRole("button", { name: trans("support.upload") });

    it(
      "keeps the upload button disabled until a file is selected and again after it is removed",
      async () => {
        const user = setupUser();
        const { container } = renderDetail();
        await screen.findAllByText("Printer on fire");
        expect(uploadButton()).toBeDisabled();

        await user.upload(fileInput(container), new File(["hello"], "notes.txt", { type: "text/plain" }));
        await waitFor(() => expect(uploadButton()).toBeEnabled());

        await user.click(screen.getByTitle("Remove file"));
        await waitFor(() => expect(uploadButton()).toBeDisabled());
      },
      DETAIL_TIMEOUT
    );

    it(
      "sends the file as base64 with its name and type, reports it, clears the selection and loads the ticket again",
      async () => {
        uploadMock.mockResolvedValue([{}]);
        const user = setupUser();
        const { container } = renderDetail();
        await screen.findAllByText("Printer on fire");
        await user.upload(fileInput(container), new File(["hello"], "notes.txt", { type: "text/plain" }));
        await waitFor(() => expect(uploadButton()).toBeEnabled());

        await user.click(uploadButton());

        await waitFor(() => expect(uploadMock).toHaveBeenCalledTimes(1));
        expect(uploadMock).toHaveBeenCalledWith(TICKET_ID, "data:text/plain;base64,aGVsbG8=", "notes.txt", "text/plain");
        expect(await screen.findByText(trans("support.ticketAttachmentUploaded"))).toBeInTheDocument();
        await waitFor(() => expect(getTicketMock).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(uploadButton()).toBeDisabled());
      },
      DETAIL_TIMEOUT
    );

    it(
      "reports an error and keeps the file when the upload fails",
      async () => {
        uploadMock.mockRejectedValue(new Error("network"));
        const user = setupUser();
        const { container } = renderDetail();
        await screen.findAllByText("Printer on fire");
        await user.upload(fileInput(container), new File(["hello"], "notes.txt", { type: "text/plain" }));
        await waitFor(() => expect(uploadButton()).toBeEnabled());

        await user.click(uploadButton());

        expect(await screen.findByText(trans("support.ticketAttachmentFailed"))).toBeInTheDocument();
        await waitFor(() => expect(uploadButton()).toBeEnabled());
      },
      DETAIL_TIMEOUT
    );

    it(
      "refuses a file of 5 MB or more and keeps the upload disabled",
      async () => {
        const user = setupUser();
        const { container } = renderDetail();
        await screen.findAllByText("Printer on fire");
        const big = new File(["x"], "big.bin", { type: "application/octet-stream" });
        Object.defineProperty(big, "size", { value: MAX_ATTACHMENT_BYTES });

        await user.upload(fileInput(container), big);

        expect(await screen.findByText(trans("support.addAttachmentFileSize"))).toBeInTheDocument();
        expect(uploadButton()).toBeDisabled();
        expect(uploadMock).not.toHaveBeenCalled();
        expect(within(container).queryByText("big.bin")).toBeNull();
      },
      DETAIL_TIMEOUT
    );

    it(
      "accepts a file just below 5 MB",
      async () => {
        const user = setupUser();
        const { container } = renderDetail();
        await screen.findAllByText("Printer on fire");
        const almost = new File(["x"], "almost.bin", { type: "application/octet-stream" });
        Object.defineProperty(almost, "size", { value: MAX_ATTACHMENT_BYTES - 1 });

        await user.upload(fileInput(container), almost);

        await waitFor(() => expect(uploadButton()).toBeEnabled());
      },
      DETAIL_TIMEOUT
    );
  });
});
