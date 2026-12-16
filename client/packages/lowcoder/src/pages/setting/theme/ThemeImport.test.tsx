import { render, screen, waitFor } from "@testing-library/react";
import { setupUser } from "test/user.test.helpers";
import { ThemeImport } from "./ThemeImport";

const TRIGGER_TEXT = "Import file";
const jsonFile = (name = "theme.json") => new File(["{}"], name, { type: "application/json" });
const fileInput = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;

describe("ThemeImport", () => {
  it("renders its children as the upload trigger and restricts the picker to JSON, one file", () => {
    render(
      <ThemeImport onImport={jest.fn()}>
        <button>{TRIGGER_TEXT}</button>
      </ThemeImport>
    );
    expect(screen.getByRole("button", { name: TRIGGER_TEXT })).toBeInTheDocument();
    expect(fileInput().accept).toBe(".json,application/json");
    expect(fileInput().multiple).toBe(false);
  });

  it("hands the chosen file to onImport", async () => {
    const user = setupUser();
    const onImport = jest.fn().mockResolvedValue(undefined);
    render(
      <ThemeImport onImport={onImport}>
        <button>{TRIGGER_TEXT}</button>
      </ThemeImport>
    );
    const file = jsonFile("brand.json");
    await user.upload(fileInput(), file);
    await waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
    expect(onImport.mock.calls[0][0].name).toBe("brand.json");
  });

  it("contains a failed import: the trigger stays usable and the next file is handed over", async () => {
    const user = setupUser();
    const onImport = jest.fn().mockRejectedValueOnce(new Error("bad theme")).mockResolvedValue(undefined);
    render(
      <ThemeImport onImport={onImport}>
        <button>{TRIGGER_TEXT}</button>
      </ThemeImport>
    );
    await user.upload(fileInput(), jsonFile("first.json"));
    await waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
    await user.upload(fileInput(), jsonFile("second.json"));
    await waitFor(() => expect(onImport).toHaveBeenCalledTimes(2));
    expect(onImport.mock.calls[1][0].name).toBe("second.json");
    expect(screen.getByRole("button", { name: TRIGGER_TEXT })).toBeInTheDocument();
  });

  it("does not accept a file while disabled", async () => {
    const user = setupUser();
    const onImport = jest.fn();
    render(
      <ThemeImport disabled onImport={onImport}>
        <button disabled>{TRIGGER_TEXT}</button>
      </ThemeImport>
    );
    await user.upload(fileInput(), jsonFile());
    expect(onImport).not.toHaveBeenCalled();
  });
});
