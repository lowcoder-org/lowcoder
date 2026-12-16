import { render, screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { setupUser } from "test/user.test.helpers";
import SupaDemoDisplay from "./supademoDisplay";

// cold antd rendering runs slower under the full suite's load: each test that renders has its own timeout
const TEST_TIMEOUT_MS = 20000;
const DEMO_URL = "https://demo.example.test/embed/1";

describe("SupaDemoDisplay", () => {
  it("shows the demo button and its label, and keeps the demo closed", () => {
    render(<SupaDemoDisplay url={DEMO_URL} />);
    expect(screen.getByRole("button")).toBeInTheDocument();
    expect(screen.getByText(trans("editorTutorials.interactiveDemo"))).toBeInTheDocument();
    expect(screen.queryByTitle("Temporary State Usage")).not.toBeInTheDocument();
  }, TEST_TIMEOUT_MS);

  it("opens the demo in a dialog when the button is clicked", async () => {
    const user = setupUser();
    render(<SupaDemoDisplay url={DEMO_URL} />);

    await user.click(screen.getByRole("button"));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(trans("editorTutorials.interactiveDemo"))).toBeInTheDocument();
    expect(within(dialog).getByTitle("Temporary State Usage")).toHaveAttribute("src", DEMO_URL);
  }, TEST_TIMEOUT_MS);

  it("opens the demo when the label is clicked", async () => {
    const user = setupUser();
    render(<SupaDemoDisplay url={DEMO_URL} />);

    await user.click(screen.getByText(trans("editorTutorials.interactiveDemo")));

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  }, TEST_TIMEOUT_MS);

  it("has no label when asked not to show the text", () => {
    render(<SupaDemoDisplay url={DEMO_URL} showText={false} />);
    expect(screen.queryByText(trans("editorTutorials.interactiveDemo"))).not.toBeInTheDocument();
    expect(screen.getByRole("button")).toBeInTheDocument();
  }, TEST_TIMEOUT_MS);

  it("closes the dialog with its close button and sizes it as asked", async () => {
    const user = setupUser();
    render(<SupaDemoDisplay url={DEMO_URL} modalWidth="50%" modalTop="10%" />);

    await user.click(screen.getByRole("button"));
    const dialog = await screen.findByRole("dialog");
    const modal = dialog.closest(".ant-modal") as HTMLElement;
    expect(modal.style.width).toBe("50%");
    expect(modal.style.top).toBe("10%");

    await user.click(within(dialog).getByRole("button", { name: /close/i }));

    // antd keeps the content in the page, hidden, once the close animation is over
    await waitFor(() => {
      expect(screen.getByTitle("Temporary State Usage").closest(".ant-modal-wrap")).toHaveStyle({ display: "none" });
    });
  }, TEST_TIMEOUT_MS);
});
