import { cloneDeep } from "lodash";
import Api from "api/api";
import { HttpMethod, stubApi } from "test/httpBoundary.test.helpers";

// The contract of one API function with the server: the verb, the URL, the body and the query parameters it sends, and that
// the caller gets the server's response back. Built on `stubApi` (test/httpBoundary.test.helpers.ts), which answers by verb and
// exact URL, records the final request and fails the test when a call has no route.

export type ApiContract = {
  name: string;
  call: () => Promise<{ data?: unknown; status?: number; statusText?: string; headers?: unknown }>;
  method: HttpMethod;
  url: string;
  /** The body `Api` is given; leave out when the function sends none. */
  body?: unknown;
  /** The query parameters `Api` is given; leave out when the function sends none. */
  params?: unknown;
};

const CONTRACT_STATUS = 203;
const CONTRACT_STATUS_TEXT = "Non-Authoritative";
const CONTRACT_HEADER = "x-contract-marker";
const CONTRACT_HEADER_VALUE = "marker-7f31";

export const CONTRACT_ANSWER = { success: true, data: "answer-of-the-server" };

export async function expectContract(contract: ApiContract) {
  // the expected body and query are copied BEFORE the call, so a client that mutates the fixture it was given in place
  // cannot change both sides of the comparison
  const expectedBody = cloneDeep(contract.body);
  const expectedParams = cloneDeep(contract.params);
  const api = stubApi({ [contract.method]: { [contract.url]: CONTRACT_ANSWER } });
  // the stub answers with a fixed status and no headers: give the answer a distinctive status and header, so that a client
  // that returns only `{ data }` (or rebuilds the response) is seen
  const spy = Api[contract.method as "get" | "post" | "put" | "patch" | "delete"] as unknown as jest.SpyInstance;
  const stubbed = spy.getMockImplementation()!;
  spy.mockImplementation(async (...args: unknown[]) => ({
    ...(await stubbed(...args)),
    status: CONTRACT_STATUS,
    statusText: CONTRACT_STATUS_TEXT,
    headers: { [CONTRACT_HEADER]: CONTRACT_HEADER_VALUE },
  }));
  const response = await contract.call();
  console.log(`[${contract.name}]`, JSON.stringify(api.calls().map(({ method, url, body, params }) => ({ method, url, body, params }))));
  // the caller gets the response as it came, not only its data
  expect(response.status).toBe(CONTRACT_STATUS);
  expect(response.statusText).toBe(CONTRACT_STATUS_TEXT);
  expect(response.headers).toEqual({ [CONTRACT_HEADER]: CONTRACT_HEADER_VALUE });
  expect(response.data).toBe(CONTRACT_ANSWER);
  const calls = api.calls();
  expect(calls).toHaveLength(1);
  expect(calls[0].method).toBe(contract.method);
  expect(calls[0].url).toBe(contract.url);
  expect(calls[0].body).toEqual(expectedBody);
  expect(calls[0].params).toEqual(expectedParams);
}
