import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { SECRET_MARKER, timeoutAxiosError } from "api/datasourceFailureFixtures";
import { Environment } from "./types/environment.types";
import { useSingleEnvironmentContext } from "./context/SingleEnvironmentContext";
import EnvironmentDetail from "./EnvironmentDetail";

jest.mock("./context/SingleEnvironmentContext", () => ({ useSingleEnvironmentContext: jest.fn() }));
jest.mock("@lowcoder-ee/util/history", () => ({ __esModule: true, default: { push: jest.fn() } }));
jest.mock("./components/UnlicensedEnvironmentView", () => ({ __esModule: true, default: () => null }));
/** The modal is replaced by one button that hands the edited environment to the page's save handler, as the modal's form does. */
jest.mock("./components/EditEnvironmentModal", () => ({
  __esModule: true,
  default: (props: { onSave: (data: Partial<Environment>) => Promise<void> }) => (
    <button onClick={() => props.onSave({})}>save-environment</button>
  ),
}));

const LABEL = "Failed to update environment:";
const UNLICENSED_ENVIRONMENT = { environmentId: "env", isLicensed: false } as Environment;
let consoleError: jest.SpyInstance;

beforeEach(() => {
  // resetMocks clears spies before each test, so they are created here
  consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe("EnvironmentDetail when updating the environment fails", () => {
  test("logs the message and request line only, never the Bearer key or the request body", async () => {
    const updateEnvironmentData = jest.fn().mockRejectedValue(timeoutAxiosError());
    (useSingleEnvironmentContext as jest.Mock).mockReturnValue({
      environment: UNLICENSED_ENVIRONMENT,
      isLoading: false,
      error: null,
      updateEnvironmentData,
    });
    render(<EnvironmentDetail />);

    fireEvent.click(screen.getByText("save-environment"));

    await waitFor(() => expect(consoleError).toHaveBeenCalledWith(LABEL, expect.anything()));
    console.log("[EnvironmentDetail] console.error arguments", JSON.stringify(consoleError.mock.calls));
    expect(updateEnvironmentData).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain(SECRET_MARKER);
  });
});
