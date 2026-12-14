import Api from "api/api";
import UserApi from "api/userApi";

const PASSWORD_URL = "/users/password";
const PASSWORD_SECRET = "P-MARK-1234";
const BODY_ARGUMENT = 1;
const QUERY_ARGUMENT = 2;

describe("UserApi.setPassword", () => {
  let post: jest.SpyInstance;

  beforeEach(() => {
    // resetMocks clears spies before each test, so they are created here
    post = jest.spyOn(Api, "post").mockResolvedValue({ data: { success: true } } as any);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("sends the password in the request body, never in the URL query", async () => {
    await UserApi.setPassword({ password: PASSWORD_SECRET });

    console.log("[userApi] post arguments", JSON.stringify(post.mock.calls[0]));
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe(PASSWORD_URL);
    expect(post.mock.calls[0][BODY_ARGUMENT]).toEqual({ password: PASSWORD_SECRET });
    expect(post.mock.calls[0][QUERY_ARGUMENT]).toBeUndefined();
  });
});
