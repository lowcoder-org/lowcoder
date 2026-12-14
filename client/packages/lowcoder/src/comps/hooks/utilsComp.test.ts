import UserApi from "@lowcoder-ee/api/userApi";
import { messageInstance } from "components/GlobalInstances";
// loaded first, as the application does: the comp modules import each other in a cycle
import "comps/queries/queryComp";
import { RESET_PASSWORD_REQUEST_FAILED, UtilsComp } from "./utilsComp";

/** What `utils.resetPassword` resolves or rejects with, and which message it shows. */
jest.mock("@lowcoder-ee/api/userApi", () => ({ __esModule: true, default: { updatePassword: jest.fn() } }));
jest.mock("components/GlobalInstances", () => ({ messageInstance: { error: jest.fn() } }));

const updatePassword = UserApi.updatePassword as unknown as jest.Mock;
const showError = messageInstance.error as unknown as jest.Mock;

function resetPassword(...params: string[]): Promise<unknown> {
  const comp = new UtilsComp({}) as any;
  const method = comp.getMethodConfigInfo().find((config: any) => config.method.name === "resetPassword");
  return method.execute(comp, params);
}

const shown = () => showError.mock.calls.map((call) => call[0]);

describe("utils.resetPassword", () => {
  test("resolves true and shows nothing when the password is changed", async () => {
    updatePassword.mockResolvedValue({ data: { success: true } });

    await expect(resetPassword("old", "new")).resolves.toBe(true);

    expect(updatePassword).toHaveBeenCalledWith({ oldPassword: "old", newPassword: "new" });
    expect(shown()).toEqual([]);
  });

  test("rejects with the server's message and shows it once", async () => {
    updatePassword.mockResolvedValue({ data: { success: false, message: "The old password is wrong" } });

    await expect(resetPassword("bad", "new")).rejects.toThrow("The old password is wrong");

    expect(shown()).toEqual(["The old password is wrong"]);
  });

  test.each([[["", "new"]], [["old", ""]], [[]]])("rejects %j without calling the server", async (params) => {
    await expect(resetPassword(...params)).rejects.toThrow("requires both old and new passwords");

    expect(updatePassword).not.toHaveBeenCalled();
    expect(shown()).toHaveLength(1);
  });

  test("rejects with the message of a rejected request", async () => {
    updatePassword.mockRejectedValue({ message: "not supported" });

    await expect(resetPassword("old", "new")).rejects.toMatchObject({ message: "not supported" });

    expect(shown()).toEqual(["not supported"]);
  });

  test("rejects with the request's message when it got no answer", async () => {
    updatePassword.mockResolvedValue({ message: "Network Error", isAxiosError: true });

    await expect(resetPassword("old", "new")).rejects.toThrow(new Error("Network Error"));

    expect(shown()).toEqual(["Network Error"]);
  });

  test("rejects with its own text when an unanswered request brings none", async () => {
    updatePassword.mockResolvedValue({ isAxiosError: true });

    await expect(resetPassword("old", "new")).rejects.toThrow(RESET_PASSWORD_REQUEST_FAILED);

    expect(shown()).toEqual([RESET_PASSWORD_REQUEST_FAILED]);
  });
});
