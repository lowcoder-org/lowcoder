import { render, screen, waitFor } from "@testing-library/react";
import { useContext } from "react";
import { TriggeredDialog, TriggeredDialogContext } from "lowcoder-design/src/components/TriggeredDialog";
import { stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";

beforeEach(() => {
  stubMatchMedia(false);
});

function Navigator() {
  const { changeContent, setModalVisible } = useContext(TriggeredDialogContext);
  return (
    <div>
      <span>first page</span>
      <button onClick={() => changeContent(<span>second page</span>, true, "Second title")}>go deeper</button>
      <button onClick={() => setModalVisible(false)}>close from inside</button>
    </div>
  );
}

function renderDialog() {
  return render(
    <TriggeredDialog trigger={<button>open dialog</button>} initialTitle="First title">
      <Navigator />
    </TriggeredDialog>
  );
}

describe("[TriggeredDialog]", () => {
  it("is closed until its trigger is clicked", async () => {
    const user = setupUser();
    renderDialog();
    expect(screen.queryByText("first page")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "open dialog" }));
    expect(await screen.findByText("first page")).toBeInTheDocument();
    expect(screen.getByText("First title")).toBeInTheDocument();
  });

  it("renders no trigger element without a trigger", () => {
    const { container } = render(<TriggeredDialog trigger={undefined} initialTitle="T">
        content
      </TriggeredDialog>);
    expect(container).toBeEmptyDOMElement();
  });

  it("has neither a back link nor footer buttons on the first page", async () => {
    const user = setupUser();
    renderDialog();
    await user.click(screen.getByRole("button", { name: "open dialog" }));
    await screen.findByText("first page");
    expect(screen.queryByText("icon-Pack-up.svg")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "OK" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
  });

  it("switches to sub content with a back link and returns to the first page through it", async () => {
    const user = setupUser();
    renderDialog();
    await user.click(screen.getByRole("button", { name: "open dialog" }));
    await user.click(await screen.findByRole("button", { name: "go deeper" }));
    expect(screen.getByText("second page")).toBeInTheDocument();
    expect(screen.getByText("Second title")).toBeInTheDocument();
    expect(screen.queryByText("first page")).not.toBeInTheDocument();

    await user.click(screen.getByText("icon-Pack-up.svg"));
    expect(screen.getByText("first page")).toBeInTheDocument();
    expect(screen.getByText("First title")).toBeInTheDocument();
    expect(screen.queryByText("icon-Pack-up.svg")).not.toBeInTheDocument();
  });

  it("closes from the close icon and from inside its content", async () => {
    const user = setupUser();
    renderDialog();
    await user.click(screen.getByRole("button", { name: "open dialog" }));
    await user.click(await screen.findByText("icon-close.svg"));
    await waitFor(() => expect(screen.queryByText("first page")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "open dialog" }));
    await user.click(await screen.findByRole("button", { name: "close from inside" }));
    await waitFor(() => expect(screen.queryByText("first page")).not.toBeInTheDocument());
  });

  it("opens again at the first page after being closed (the content is destroyed on hide)", async () => {
    const user = setupUser();
    renderDialog();
    await user.click(screen.getByRole("button", { name: "open dialog" }));
    await user.click(await screen.findByRole("button", { name: "close from inside" }));
    await waitFor(() => expect(screen.queryByText("first page")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "open dialog" }));
    expect(await screen.findByText("first page")).toBeInTheDocument();
  });
});
