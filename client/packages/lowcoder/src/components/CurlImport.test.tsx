import { screen } from "@testing-library/react";
import { render } from "@testing-library/react";
import { setupUser } from "test/user.test.helpers";
import { CurlImportModal } from "./CurlImport";
import { registerRestorer } from "test/teardown.test.helpers";

const VALID_CURL = `curl -X POST https://api.example.com/items -H "Content-Type: application/json" -d '{"name":"x"}'`;

function setup() {
  const onCancel = jest.fn();
  const onSuccess = jest.fn();
  const user = setupUser();
  render(<CurlImportModal open onCancel={onCancel} onSuccess={onSuccess} />);
  return { onCancel, onSuccess, user };
}

const commandBox = () => screen.getByPlaceholderText(/curl -X GET/);

describe("[CurlImportModal]", () => {
  it("shows nothing while closed", () => {
    render(<CurlImportModal open={false} onCancel={jest.fn()} onSuccess={jest.fn()} />);
    expect(screen.queryByText("Import from cURL")).not.toBeInTheDocument();
  });

  it("parses a pasted command, reports the parsed request and closes", async () => {
    const { onCancel, onSuccess, user } = setup();
    await user.click(commandBox());
    await user.paste(VALID_CURL);
    await user.click(screen.getByRole("button", { name: "Import" }));

    expect(onSuccess).toHaveBeenCalledTimes(1);
    const parsed = onSuccess.mock.calls[0][0];
    expect(parsed.url).toBe("https://api.example.com/items");
    expect(parsed.method).toBe("POST");
    expect(parsed.header).toMatchObject({ "Content-Type": "application/json" });
    expect(parsed.data).toEqual({ name: "x" });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("cURL command imported successfully!")).toBeInTheDocument();
  });

  it("asks for a command and imports nothing when the text is blank", async () => {
    const { onCancel, onSuccess, user } = setup();
    await user.click(commandBox());
    await user.paste("   ");
    await user.click(screen.getByRole("button", { name: "Import" }));
    expect(await screen.findByText("Please enter a cURL command")).toBeInTheDocument();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("reports a command that cannot be parsed and keeps the modal open", async () => {
    const errorLog = jest.spyOn(console, "error").mockImplementation(() => {});
    registerRestorer(() => errorLog.mockRestore());
    const { onCancel, onSuccess, user } = setup();
    await user.click(commandBox());
    await user.paste("this is not a curl command");
    await user.click(screen.getByRole("button", { name: "Import" }));
    expect(await screen.findByText(/Failed to parse cURL command/)).toBeInTheDocument();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    expect(errorLog).toHaveBeenCalledWith("Error parsing cURL command:", expect.objectContaining({ message: "Invalid URL" }));
  });

  it("clears the typed command when cancelled", async () => {
    const { onCancel, user } = setup();
    await user.click(commandBox());
    await user.paste(VALID_CURL);
    expect(commandBox()).toHaveValue(VALID_CURL);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(commandBox()).toHaveValue("");
  });
});
