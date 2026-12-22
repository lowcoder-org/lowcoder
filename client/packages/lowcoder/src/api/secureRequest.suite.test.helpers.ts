import { loadSecureFlowModule, SecureFlowHarness } from "api/secureFlow.test.helpers";

// The behaviour that subscriptionApi, supportApi, newsApi and iconFlowApi share, because each of them carries its own copy of
// `secureRequest`: a lazily created axios instance for the flow service, a request with credentials and a cancel token, a
// timeout that cancels the request, ONE retry with a fresh token and its own timeout, and the clean-up of the timers.
// Only the numbers and the console level differ per module, so the suite is parameterised and every module's test file runs it.

export type SecureRequestSuiteConfig = {
  /** Describe title, e.g. "SubscriptionApi.secureRequest". */
  title: string;
  /** Module path as `require` takes it, e.g. "api/subscriptionApi". */
  modulePath: string;
  /** Timeout of the first attempt when the caller names none. */
  firstTimeoutMs: number;
  /** Timeout of the retry. */
  retryTimeoutMs: number;
  /** Whether `secureRequest(body, timeout)` accepts a timeout (supportApi has a fixed one). */
  acceptsTimeout: boolean;
  /** Console level used when a request fails with an ordinary error. */
  errorLog: "warn" | "error";
  /** Console level used when the retry fails. */
  retryFailureLog: "warn" | "error";
  /** Whether the timeout cancellation itself is logged as a warning. */
  logsCancellation: boolean;
  /** The register ID of the defect that a failed retry leaves its timer running (see the it.failing below). */
  retryTimerDefectId: string;
};

type SecureModule = { default: { secureRequest: (body: any, timeout?: number) => Promise<any> } };

const BODY = { path: "webhook/secure/x", data: { id: 1 }, method: "post" };
const RESPONSE = { data: { data: ["answer"] }, status: 200 };
const RETRY_RESPONSE = { data: { data: ["answer-after-retry"] }, status: 200 };
const FLOW_BASE_URL = "https://api-service.lowcoder.cloud/api/flow";
const ONE_MS = 1;

export function defineSecureRequestSuite(config: SecureRequestSuiteConfig) {
  describe(config.title, () => {
    let harness: SecureFlowHarness<SecureModule>;
    let warn: jest.SpyInstance;
    let error: jest.SpyInstance;

    beforeEach(() => {
      jest.useFakeTimers();
      warn = jest.spyOn(console, "warn").mockImplementation(() => {});
      error = jest.spyOn(console, "error").mockImplementation(() => {});
      harness = loadSecureFlowModule<SecureModule>(config.modulePath);
    });

    afterEach(() => {
      // pending timers of a test must not leak into the next one
      jest.clearAllTimers();
      jest.useRealTimers();
      jest.restoreAllMocks();
    });

    const secureRequest = (body: any = BODY, timeout?: number) => harness.api.default.secureRequest(body, timeout);
    const logOf = (level: "warn" | "error") => (level === "warn" ? warn : error);
    const tokenOf = (call: number) => harness.requests[call].config.cancelToken!;

    it("creates no axios instance until the first request, then one for the flow service with a JSON content type", async () => {
      expect(harness.created).toHaveLength(0);
      const pending = secureRequest();
      pending.catch(() => {});
      expect(harness.created).toHaveLength(1);
      expect(harness.created[0].baseURL).toBe(FLOW_BASE_URL);
      expect(harness.created[0].headers).toEqual({ "Content-Type": "application/json" });
    });

    it("reuses the instance for later requests", async () => {
      harness.answer(RESPONSE);
      await secureRequest();
      await secureRequest();
      expect(harness.created).toHaveLength(1);
      expect(harness.requests).toHaveLength(2);
    });

    it("sends the body in a POST with credentials and a live cancel token, and resolves with the response", async () => {
      harness.answer(RESPONSE);
      await expect(secureRequest()).resolves.toBe(RESPONSE);
      const { config: sent } = harness.requests[0];
      console.log("[secureRequest] sent config", JSON.stringify({ ...sent, cancelToken: Boolean(sent.cancelToken) }));
      expect(sent).toMatchObject({ method: "POST", withCredentials: true, data: BODY });
      expect(sent.cancelToken).toBeDefined();
      expect(sent.cancelToken!.reason).toBeUndefined();
    });

    it("leaves no timer running after a successful request", async () => {
      harness.answer(RESPONSE);
      await secureRequest();
      expect(jest.getTimerCount()).toBe(0);
    });

    it(`cancels the request after ${config.firstTimeoutMs} ms, not before`, async () => {
      const pending = secureRequest();
      pending.catch(() => {});
      await jest.advanceTimersByTimeAsync(config.firstTimeoutMs - ONE_MS);
      expect(tokenOf(0).reason).toBeUndefined();
      expect(harness.requests).toHaveLength(1);
      await jest.advanceTimersByTimeAsync(ONE_MS);
      expect(tokenOf(0).reason?.message).toBe("Request timed out.");
      expect(harness.isCancel(tokenOf(0).reason)).toBe(true);
    });

    if (config.acceptsTimeout) {
      it("takes the timeout from the caller", async () => {
        const callerTimeoutMs = config.firstTimeoutMs + 9000;
        const pending = secureRequest(BODY, callerTimeoutMs);
        pending.catch(() => {});
        await jest.advanceTimersByTimeAsync(callerTimeoutMs - ONE_MS);
        expect(tokenOf(0).reason).toBeUndefined();
        await jest.advanceTimersByTimeAsync(ONE_MS);
        expect(tokenOf(0).reason?.message).toBe("Request timed out.");
      });
    }

    it("retries once after a cancellation, with a fresh token and the same request, and returns the retry's response", async () => {
      // the promise is observed before the clock moves, so an early rejection cannot go unhandled
      const outcome = secureRequest().then(
        (value) => ({ value }),
        (reason) => ({ reason })
      );
      await jest.advanceTimersByTimeAsync(config.firstTimeoutMs);
      expect(harness.requests).toHaveLength(2);
      const [first, retry] = harness.requests;
      expect(first.config.cancelToken).toBeDefined();
      expect(retry.config.cancelToken).toBeDefined();
      expect(retry.config.cancelToken).not.toBe(first.config.cancelToken);
      expect(retry.config.cancelToken!.reason).toBeUndefined();
      expect(retry.config).toMatchObject({ method: "POST", withCredentials: true, data: BODY });
      if (config.logsCancellation) {
        expect(warn).toHaveBeenCalledWith("Request cancelled due to timeout:", "Request timed out.");
      }
      retry.resolve(RETRY_RESPONSE);
      const settled = await outcome;
      expect(settled).toEqual({ value: RETRY_RESPONSE });
      expect((settled as { value: unknown }).value).toBe(RETRY_RESPONSE);
      expect(harness.requests).toHaveLength(2);
      expect(jest.getTimerCount()).toBe(0);
    });

    it(`gives the retry ${config.retryTimeoutMs} ms, then fails with the cancellation and does not retry again`, async () => {
      const pending = secureRequest();
      const outcome = pending.catch((reason) => reason);
      await jest.advanceTimersByTimeAsync(config.firstTimeoutMs);
      await jest.advanceTimersByTimeAsync(config.retryTimeoutMs - ONE_MS);
      expect(tokenOf(1).reason).toBeUndefined();
      await jest.advanceTimersByTimeAsync(ONE_MS);
      const reason: any = await outcome;
      expect(harness.isCancel(reason)).toBe(true);
      expect(reason.message).toBe("Retry request timed out.");
      expect(harness.requests).toHaveLength(2);
      expect(logOf(config.retryFailureLog)).toHaveBeenCalledWith(expect.stringContaining("Retry"), reason);
      expect(jest.getTimerCount()).toBe(0);
    });

    it("passes an ordinary error on without a retry, logs it and clears the timeout", async () => {
      const failure = new Error("HTTP 500");
      const pending = secureRequest();
      const outcome = pending.catch((reason) => reason);
      harness.requests[0].reject(failure);
      await expect(outcome).resolves.toBe(failure);
      expect(harness.requests).toHaveLength(1);
      expect(logOf(config.errorLog)).toHaveBeenCalledWith(expect.stringContaining("Error at"), failure);
      expect(jest.getTimerCount()).toBe(0);
    });

    it("passes an ordinary error of the retry on, as it is", async () => {
      const failure = new Error("HTTP 503 on the retry");
      const pending = secureRequest();
      const outcome = pending.catch((reason) => reason);
      await jest.advanceTimersByTimeAsync(config.firstTimeoutMs);
      harness.requests[1].reject(failure);
      await expect(outcome).resolves.toBe(failure);
      expect(harness.requests).toHaveLength(2);
      expect(logOf(config.retryFailureLog)).toHaveBeenCalledWith(expect.stringContaining("Retry"), failure);
    });

    /** Runs the scenario of a failing retry up to the point where the retry has failed with `failure`. */
    async function failTheRetry(failure: Error) {
      const outcome = secureRequest().then(
        () => undefined,
        (reason) => reason
      );
      await jest.advanceTimersByTimeAsync(config.firstTimeoutMs);
      const timersWhileRetryPending = jest.getTimerCount();
      expect(harness.requests).toHaveLength(2);
      harness.requests[1].reject(failure);
      return { rejectedWith: await outcome, timersWhileRetryPending };
    }

    it("a retry that fails with an ordinary error is started, passes that very error on and has its own timeout armed while it waits", async () => {
      const failure = new Error("HTTP 503 on the retry");
      const { rejectedWith, timersWhileRetryPending } = await failTheRetry(failure);
      expect(rejectedWith).toBe(failure);
      // the first attempt's timer has fired and was cleared: the one timer that is armed is the retry's own timeout
      expect(timersWhileRetryPending).toBe(1);
      expect(harness.requests[1].config.cancelToken!.reason).toBeUndefined();
    });

    // COV-DEF: the timer of the retry is cleared only when the retry succeeds (plans/coverage-defects.md)
    // The retry's timeout is cleared on the success path only; when the retry fails with an ordinary error the timer keeps
    // running until it fires, and it then cancels a token that nothing waits for. The first attempt's timer IS cleared in a
    // `finally`; the retry's timer is the same kind of resource and should be cleaned the same way. The test above proves the
    // scenario (retry started, error passed on, own timer armed); only the clean-up is expected to fail here.
    it.failing(`${config.retryTimerDefectId} a retry that fails leaves no timer running`, async () => {
      await failTheRetry(new Error("HTTP 503 on the retry"));
      console.log("[secureRequest] timers still running after the failed retry:", jest.getTimerCount());
      expect(jest.getTimerCount()).toBe(0);
    });
  });
}
