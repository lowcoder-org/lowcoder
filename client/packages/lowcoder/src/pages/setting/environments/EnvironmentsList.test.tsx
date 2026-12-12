import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { SECRET_MARKER, timeoutAxiosError } from "api/datasourceFailureFixtures";
import { Environment } from "./types/environment.types";
import { createEnvironment } from "./services/environments.service";
import EnvironmentsList from "./EnvironmentsList";

jest.mock("react-redux", () => ({ useSelector: () => [], useDispatch: () => () => undefined }));
jest.mock("react-router-dom", () => ({ useHistory: () => ({ push: jest.fn() }) }));
jest.mock("./services/environments.service", () => ({ createEnvironment: jest.fn() }));
jest.mock("redux/selectors/enterpriseSelectors", () => ({
  selectEnvironments: jest.fn(),
  selectEnvironmentsLoading: jest.fn(),
  selectEnvironmentsError: jest.fn(),
}));
jest.mock("./components/EnvironmentsTable", () => ({ __esModule: true, default: () => null }));
/** The modal is replaced by one button that hands a new environment to the list's save handler, as the modal's form does. */
jest.mock("./components/CreateEnvironmentModal", () => ({
  __esModule: true,
  default: (props: { onSave: (data: Partial<Environment>) => Promise<void> }) => (
    <button onClick={() => props.onSave({}).catch(() => undefined)}>save-environment</button>
  ),
}));

// antd's grid asks the window for media queries, which jsdom lacks
beforeAll(() => {
  // plain functions: the jest configuration resets mock implementations before each test
  const nothing = () => undefined;
  window.matchMedia = (() => ({ matches: false, addListener: nothing, removeListener: nothing, addEventListener: nothing, removeEventListener: nothing })) as unknown as typeof window.matchMedia;
});

const LABEL = "Failed to create environment:";
let consoleError: jest.SpyInstance;

beforeEach(() => {
  // resetMocks clears spies before each test, so they are created here
  consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe("EnvironmentsList when creating an environment fails", () => {
  test("logs the message and request line only, never the Bearer key or the request body", async () => {
    (createEnvironment as jest.Mock).mockRejectedValue(timeoutAxiosError());
    render(<EnvironmentsList />);

    fireEvent.click(screen.getByText("save-environment"));

    await waitFor(() => expect(consoleError).toHaveBeenCalledWith(LABEL, expect.anything()));
    console.log("[EnvironmentsList] console.error arguments", JSON.stringify(consoleError.mock.calls));
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain(SECRET_MARKER);
  });
});
