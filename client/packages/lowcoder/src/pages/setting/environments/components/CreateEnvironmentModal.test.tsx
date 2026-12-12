import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { SECRET_MARKER, timeoutAxiosError } from "api/datasourceFailureFixtures";
import { trans } from "i18n";
import CreateEnvironmentModal from "./CreateEnvironmentModal";

jest.mock("react-redux", () => ({ useSelector: () => false, useDispatch: () => () => undefined }));

// antd's responsive helpers ask the window for media queries, which jsdom lacks
beforeAll(() => {
  // plain functions: the jest configuration resets mock implementations before each test
  const nothing = () => undefined;
  window.matchMedia = (() => ({ matches: false, addListener: nothing, removeListener: nothing, addEventListener: nothing, removeEventListener: nothing })) as unknown as typeof window.matchMedia;
});

const LABEL = "Form validation or submission error:";
const ENVIRONMENT_NAME = "staging";
let consoleError: jest.SpyInstance;

beforeEach(() => {
  // resetMocks clears spies before each test, so they are created here
  consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe("CreateEnvironmentModal when saving fails", () => {
  test("logs the message and request line only, never the Bearer key", async () => {
    const failure = timeoutAxiosError();
    const onSave = jest.fn().mockRejectedValue(failure);
    render(<CreateEnvironmentModal visible onClose={jest.fn()} onSave={onSave} />);

    fireEvent.change(screen.getByPlaceholderText(trans("environments.modal_enterEnvironmentName")), { target: { value: ENVIRONMENT_NAME } });
    fireEvent.click(screen.getByText(trans("environments.modal_createEnvironment")));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(consoleError).toHaveBeenCalledWith(LABEL, expect.anything()));
    console.log("[CreateEnvironmentModal] console.error arguments", JSON.stringify(consoleError.mock.calls));
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain(SECRET_MARKER);
  });
});
