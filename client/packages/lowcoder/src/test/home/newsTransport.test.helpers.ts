import axios, { AxiosRequestConfig } from "axios";
import { registerRestorer } from "test/teardown.test.helpers";

// The transport of `api/newsApi`: the module keeps one axios instance, created lazily by `axios.create` at its first request,
// and runs every request through `secureRequest` (timeout, cancel token, one retry). For a page test the module has to stay the
// one the page imports, so this helper fakes the `axios.create` of the test's own registry for the news base URL instead of
// loading a second copy of the module (see api/secureFlow.test.helpers.ts, which does that for the API's own tests). Every request
// stays pending until the test settles it, or until its real cancel token fires (then it rejects with the cancel reason).
// Limit: the instance is cached by the module for the whole test file, so the fake instance outlives a single test; the
// recorded requests are cleared by `reset()`.

const NEWS_BASE_URL = "api-service.lowcoder.cloud";

export type PendingNewsRequest = {
  config: AxiosRequestConfig;
  resolve: (response: unknown) => void;
  reject: (error: unknown) => void;
};

const requests: PendingNewsRequest[] = [];

const instance = {
  request: (config: AxiosRequestConfig) =>
    new Promise((resolve, reject) => {
      requests.push({ config, resolve, reject });
      config.cancelToken?.promise.then((reason: unknown) => reject(reason));
    }),
};

/** Fakes the news instance for the current test and forgets the requests of earlier ones. Restored after the test. */
export function installNewsTransport() {
  requests.length = 0;
  const original = axios.create;
  const create = jest.spyOn(axios, "create").mockImplementation(((config?: AxiosRequestConfig) =>
    config?.baseURL?.includes(NEWS_BASE_URL) ? instance : original.call(axios, config)) as typeof axios.create);
  registerRestorer(() => {
    create.mockRestore();
    // a request that is still open keeps its timeout alive and could start a retry in the next test: end it with a plain error
    // (not a cancellation, which the module retries) so that its `finally` clears the timer
    const open = requests.splice(0);
    open.forEach((request) => request.reject(new Error("test ended")));
  });

  const forPath = (path: string) => requests.filter((request) => (request.config.data as { path: string }).path === path);
  return {
    requests: () => [...requests],
    /** The requests sent to one webhook, in order. */
    forPath,
    /** The newest request to one webhook. */
    last: (path: string) => forPath(path).slice(-1)[0],
  };
}
