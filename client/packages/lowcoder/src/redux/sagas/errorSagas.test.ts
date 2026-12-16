import { runSaga } from "redux-saga";
import { callAPI, getDefaultActionError } from "./errorSagas";

const REQUEST = { id: "r1" };

test("the default error text names the action", () => {
  expect(getDefaultActionError("saving the page")).toBe("Incurred an error when saving the page");
});

describe("callAPI", () => {
  test("calls the api with the payload and returns its result", async () => {
    const api = jest.fn().mockResolvedValue({ ok: true });

    const result = await runSaga({ dispatch: () => undefined, getState: () => ({}) }, callAPI, api, REQUEST).toPromise();

    expect(api).toHaveBeenCalledWith(REQUEST);
    expect(result).toEqual({ ok: true });
  });

  test("a rejection is returned to the caller instead of being thrown", async () => {
    const failure = new Error("rejected");
    const api = jest.fn().mockRejectedValue(failure);

    const result = await runSaga({ dispatch: () => undefined, getState: () => ({}) }, callAPI, api, REQUEST).toPromise();

    expect(result).toBe(failure);
  });
});
