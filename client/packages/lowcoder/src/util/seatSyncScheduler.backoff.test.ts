import { createSeatSyncScheduler } from "util/seatSyncScheduler";

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};
const FIRST_DELAY_MS = 500;
const BASE_RETRY_MS = 5000;
const MAX_RETRY_MS = 60000;
const RECONCILE_MS = 60000;

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe("retry delays after failures", () => {
  it("doubles from 5 s up to a cap of 60 s, then stays there", async () => {
    const sync = jest.fn().mockRejectedValue(new Error("down"));
    const scheduler = createSeatSyncScheduler(sync, jest.fn());
    scheduler.request();
    jest.advanceTimersByTime(FIRST_DELAY_MS);
    await flush();
    expect(sync).toHaveBeenCalledTimes(1);
    const expectedDelays = [BASE_RETRY_MS, 10000, 20000, 40000, MAX_RETRY_MS, MAX_RETRY_MS];
    for (const [index, delay] of expectedDelays.entries()) {
      jest.advanceTimersByTime(delay - 1);
      await flush();
      expect(sync).toHaveBeenCalledTimes(index + 1); // not yet
      jest.advanceTimersByTime(1);
      await flush();
      expect(sync).toHaveBeenCalledTimes(index + 2);
    }
    scheduler.stop();
  });

  it("goes back to the base delay after a success", async () => {
    const sync = jest.fn().mockRejectedValueOnce(new Error("a")).mockRejectedValueOnce(new Error("b")).mockResolvedValueOnce(undefined).mockRejectedValue(new Error("c"));
    const scheduler = createSeatSyncScheduler(sync, jest.fn());
    scheduler.request();
    jest.advanceTimersByTime(FIRST_DELAY_MS);
    await flush();
    jest.advanceTimersByTime(BASE_RETRY_MS);
    await flush();
    jest.advanceTimersByTime(10000);
    await flush();
    expect(sync).toHaveBeenCalledTimes(3); // the third call succeeded
    jest.advanceTimersByTime(RECONCILE_MS);
    await flush();
    expect(sync).toHaveBeenCalledTimes(4); // reconciled after a minute; this one fails
    jest.advanceTimersByTime(BASE_RETRY_MS - 1);
    await flush();
    expect(sync).toHaveBeenCalledTimes(4);
    jest.advanceTimersByTime(1);
    await flush();
    expect(sync).toHaveBeenCalledTimes(5); // the delay after the first new failure is 5 s again, not 20 s
    scheduler.stop();
  });

  it("reports each outcome to the error callback", async () => {
    const onError = jest.fn();
    const sync = jest.fn().mockRejectedValueOnce(new Error("a")).mockResolvedValue(undefined);
    const scheduler = createSeatSyncScheduler(sync, onError);
    scheduler.request();
    jest.advanceTimersByTime(FIRST_DELAY_MS);
    await flush();
    expect(onError.mock.calls).toEqual([[true]]);
    jest.advanceTimersByTime(BASE_RETRY_MS);
    await flush();
    expect(onError.mock.calls).toEqual([[true], [false]]);
    scheduler.stop();
  });
});

describe("after stop", () => {
  it("a request does not start anything", async () => {
    const sync = jest.fn().mockResolvedValue(undefined);
    const scheduler = createSeatSyncScheduler(sync, jest.fn());
    scheduler.stop();
    scheduler.request();
    jest.advanceTimersByTime(RECONCILE_MS * 2);
    await flush();
    expect(sync).not.toHaveBeenCalled();
  });

  it("a failure that arrives late is not reported and schedules no retry", async () => {
    let fail!: (error: Error) => void;
    const sync = jest.fn(() => new Promise<void>((_resolve, reject) => (fail = reject)));
    const onError = jest.fn();
    const scheduler = createSeatSyncScheduler(sync, onError);
    scheduler.request();
    jest.advanceTimersByTime(FIRST_DELAY_MS);
    scheduler.stop();
    fail(new Error("late"));
    await flush();
    jest.advanceTimersByTime(RECONCILE_MS * 2);
    expect(onError).not.toHaveBeenCalled();
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it("a timer that was pending is cancelled", async () => {
    const sync = jest.fn().mockResolvedValue(undefined);
    const scheduler = createSeatSyncScheduler(sync, jest.fn());
    scheduler.request();
    scheduler.stop();
    jest.advanceTimersByTime(RECONCILE_MS);
    await flush();
    expect(sync).not.toHaveBeenCalled();
  });
});

describe("follow-up requests", () => {
  it("an edit during a sync gets a follow-up after 500 ms instead of the minute of the periodic run", async () => {
    let finish!: () => void;
    const sync = jest.fn().mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve))).mockResolvedValue(undefined);
    const scheduler = createSeatSyncScheduler(sync, jest.fn());
    scheduler.request();
    jest.advanceTimersByTime(FIRST_DELAY_MS);
    scheduler.request();
    finish();
    await flush();
    jest.advanceTimersByTime(FIRST_DELAY_MS - 1);
    await flush();
    expect(sync).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    await flush();
    expect(sync).toHaveBeenCalledTimes(2);
    scheduler.stop();
  });

  it("without an edit during the sync the next run is a minute later", async () => {
    const sync = jest.fn().mockResolvedValue(undefined);
    const scheduler = createSeatSyncScheduler(sync, jest.fn());
    scheduler.request();
    jest.advanceTimersByTime(FIRST_DELAY_MS);
    await flush();
    jest.advanceTimersByTime(RECONCILE_MS - 1);
    await flush();
    expect(sync).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    await flush();
    expect(sync).toHaveBeenCalledTimes(2);
    scheduler.stop();
  });
});
