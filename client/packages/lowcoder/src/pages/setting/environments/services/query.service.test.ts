import { SECRET_MARKER, timeoutAxiosError } from "api/datasourceFailureFixtures";
import { getMergedWorkspaceQueries } from "./query.service";
import { getWorkspaceQueries } from "./environments.service";

jest.mock("./environments.service", () => ({ getWorkspaceQueries: jest.fn() }));
jest.mock("./managed-objects.service", () => ({ getManagedObjects: jest.fn(), ManagedObjectType: { QUERY: "QUERY" }, transferManagedObject: jest.fn() }));

const LABEL = "Error in getMergedWorkspaceQueries:";
let consoleError: jest.SpyInstance;

beforeEach(() => {
  // resetMocks clears spies before each test, so they are created here
  consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe("getMergedWorkspaceQueries failure", () => {
  test("logs the message and request line only, never the Bearer key, and rethrows the original error", async () => {
    // the environments pages use plain axios: its error carries the Bearer environment key in config.headers
    const failure = timeoutAxiosError();
    (getWorkspaceQueries as jest.Mock).mockRejectedValue(failure);

    await expect(getMergedWorkspaceQueries("ws", "env", SECRET_MARKER, "https://api.example.com")).rejects.toBe(failure);

    console.log("[query.service] console.error arguments", JSON.stringify(consoleError.mock.calls));
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError.mock.calls[0][0]).toBe(LABEL);
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain(SECRET_MARKER);
  });
});
