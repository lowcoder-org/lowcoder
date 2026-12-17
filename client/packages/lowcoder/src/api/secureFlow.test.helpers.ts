import type { AxiosRequestConfig } from "axios";

// The transport of the "secure flow" clients (subscriptionApi, supportApi, newsApi, iconFlowApi). Each of them keeps its own
// module-level axios instance (created lazily by `axios.create`) and runs every request through `secureRequest`, which owns a
// timeout, a cancel token and one retry. This helper loads such a module in an isolated registry, replaces `axios.create` of
// THAT registry with a fake instance and gives the test control over every request the module sends:
//  - a request stays pending until the test settles it, or until the real axios cancel token of the request is cancelled
//    (then it rejects with the cancel reason, as the real adapter does), so timeout and retry run for real under fake timers;
//  - `answer(value)` makes every following request resolve at once.
// Limits: it is the axios instance that is faked, not the network; the request interceptor of `Api` is not involved (these
// modules have no interceptors).

export type PendingRequest = {
  config: AxiosRequestConfig;
  resolve: (response: unknown) => void;
  reject: (error: unknown) => void;
};

export type SecureFlowHarness<M> = {
  /** The freshly loaded module. */
  api: M;
  /** The arguments of every `axios.create` call of the isolated registry. */
  created: AxiosRequestConfig[];
  /** Every request sent through the instance, in order. */
  requests: PendingRequest[];
  /** From now on every request resolves at once with `response`. */
  answer: (response: unknown) => void;
  /** From now on every request rejects at once with `error`. */
  fail: (error: unknown) => void;
  /** The real `axios` of the isolated registry, for `isCancel`. */
  isCancel: (value: unknown) => boolean;
};

export function loadSecureFlowModule<M>(modulePath: string): SecureFlowHarness<M> {
  const created: AxiosRequestConfig[] = [];
  const requests: PendingRequest[] = [];
  let immediate: { response: unknown } | { error: unknown } | undefined;
  let api!: M;
  let isCancel!: (value: unknown) => boolean;

  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const axios = require("axios").default;
    isCancel = (value) => axios.isCancel(value);
    const instance = {
      request: (config: AxiosRequestConfig) => {
        if (immediate) {
          requests.push({ config, resolve: () => {}, reject: () => {} });
          return "error" in immediate ? Promise.reject(immediate.error) : Promise.resolve(immediate.response);
        }
        return new Promise((resolve, reject) => {
          requests.push({ config, resolve, reject });
          // the real adapter aborts the request and rejects with the cancel reason
          config.cancelToken?.promise.then(
            (reason: unknown) => reject(reason),
            () => undefined // the cancel token promise never rejects; the handler only ends the chain
          );
        });
      },
    };
    jest.spyOn(axios, "create").mockImplementation(((config: AxiosRequestConfig) => {
      created.push(config);
      return instance;
    }) as any);
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    api = require(modulePath);
  });

  return {
    api,
    created,
    requests,
    answer: (response) => {
      immediate = { response };
    },
    fail: (error) => {
      immediate = { error };
    },
    isCancel,
  };
}
