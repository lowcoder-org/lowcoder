import dayjs from "dayjs";
import {
  DATE_FORMAT,
  DATE_TIME_FORMAT,
  DateParser,
  formatChatTime,
  formatTimestamp,
  parseMessageTimestamp,
  TIME_FORMAT,
  TimeParser,
  timestampToHumanReadable,
} from "util/dateTimeUtils";

const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const pad = (n: number) => String(n).padStart(2, "0");

// "now" is built from local components, so the expectations do not depend on the time zone of the machine
const NOW = new Date(2026, 5, 15, 15, 30, 0); // 15 June 2026, 15:30 local

describe("formatTimestamp", () => {
  it("formats epoch milliseconds in local time as YYYY-MM-DD HH:mm, zero padded, without seconds", () => {
    const local = new Date(2024, 0, 5, 3, 7, 59); // 5 Jan 2024 03:07:59
    expect(formatTimestamp(local.getTime())).toBe("2024-01-05 03:07");
  });

  it("matches the local fields of the date for an arbitrary instant", () => {
    const timestamp = Date.UTC(2023, 10, 30, 23, 59, 30);
    const d = new Date(timestamp);
    expect(formatTimestamp(timestamp)).toBe(
      `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
    );
  });

  it("treats the input as milliseconds, not seconds", () => {
    const d = new Date(1_000_000_000_000); // September 2001
    expect(formatTimestamp(d.getTime()).startsWith("2001-")).toBe(true);
  });
});

describe("timestampToHumanReadable", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });
  afterEach(() => jest.useRealTimers());

  it("is empty for a missing timestamp, including 0", () => {
    expect(timestampToHumanReadable(undefined)).toBe("");
    expect(timestampToHumanReadable(0)).toBe("");
  });

  it("is relative to now within the default interval of an hour", () => {
    expect(timestampToHumanReadable(NOW.getTime() - 5 * MINUTE_MS)).toBe("5 minutes ago");
    expect(timestampToHumanReadable(NOW.getTime() - 10_000)).toBe("a few seconds ago");
  });

  it("is still relative at exactly the interval and absolute one millisecond later", () => {
    expect(timestampToHumanReadable(NOW.getTime() - HOUR_MS)).toBe("an hour ago");
    const older = NOW.getTime() - HOUR_MS - 1;
    expect(timestampToHumanReadable(older)).toBe(formatTimestamp(older));
  });

  it("is absolute (YYYY-MM-DD HH:mm) beyond the interval", () => {
    const old = new Date(2025, 11, 24, 8, 5, 40).getTime();
    expect(timestampToHumanReadable(old)).toBe("2025-12-24 08:05");
  });

  it("honours a custom interval", () => {
    const tenMinutesAgo = NOW.getTime() - 10 * MINUTE_MS;
    expect(timestampToHumanReadable(tenMinutesAgo, MINUTE_MS)).toBe(formatTimestamp(tenMinutesAgo));
    expect(timestampToHumanReadable(tenMinutesAgo, 20 * MINUTE_MS)).toBe("10 minutes ago");
  });

  it("describes a future timestamp relative to now", () => {
    expect(timestampToHumanReadable(NOW.getTime() + 5 * MINUTE_MS)).toBe("in 5 minutes");
  });
});

describe("parseMessageTimestamp", () => {
  const ISO = "2026-03-04T05:06:07.000Z";

  it("reads timestamp, createdAt, created_at and time, in that order of precedence", () => {
    const at = (iso: string) => dayjs(iso).valueOf();
    expect(parseMessageTimestamp({ timestamp: "2026-01-01T00:00:00Z", createdAt: "2027-01-01T00:00:00Z" })?.valueOf()).toBe(at("2026-01-01T00:00:00Z"));
    expect(parseMessageTimestamp({ createdAt: "2027-01-01T00:00:00Z", created_at: "2028-01-01T00:00:00Z" })?.valueOf()).toBe(at("2027-01-01T00:00:00Z"));
    expect(parseMessageTimestamp({ created_at: "2028-01-01T00:00:00Z", time: "2029-01-01T00:00:00Z" })?.valueOf()).toBe(at("2028-01-01T00:00:00Z"));
    expect(parseMessageTimestamp({ time: ISO })?.valueOf()).toBe(at(ISO));
  });

  it("skips null and undefined fields but accepts 0 and empty-looking numbers as real values", () => {
    expect(parseMessageTimestamp({ timestamp: null, createdAt: ISO })?.valueOf()).toBe(dayjs(ISO).valueOf());
    expect(parseMessageTimestamp({ timestamp: 0 })?.valueOf()).toBe(0);
  });

  it("accepts epoch milliseconds and Date objects", () => {
    expect(parseMessageTimestamp({ timestamp: 1_700_000_000_000 })?.valueOf()).toBe(1_700_000_000_000);
    expect(parseMessageTimestamp({ time: new Date(1_700_000_000_000) })?.valueOf()).toBe(1_700_000_000_000);
  });

  it("is null when no field is present", () => {
    expect(parseMessageTimestamp({})).toBeNull();
    expect(parseMessageTimestamp({ text: "hi" })).toBeNull();
  });

  it("is null when the value does not parse as a date", () => {
    expect(parseMessageTimestamp({ timestamp: "not a date" })).toBeNull();
    expect(parseMessageTimestamp({ timestamp: NaN })).toBeNull();
  });

  it("does not fall through to a later field when the first present one is invalid", () => {
    expect(parseMessageTimestamp({ timestamp: "garbage", createdAt: ISO })).toBeNull();
  });
});

describe("formatChatTime", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });
  afterEach(() => jest.useRealTimers());
  const secondsAgo = (s: number) => dayjs(NOW).subtract(s, "second");

  it("says 'Just now' below a minute, and also for a time in the future", () => {
    expect(formatChatTime(secondsAgo(0))).toBe("Just now");
    expect(formatChatTime(secondsAgo(59))).toBe("Just now");
    expect(formatChatTime(secondsAgo(-300))).toBe("Just now");
  });

  it("switches to a relative description at 60 seconds, up to one hour", () => {
    expect(formatChatTime(secondsAgo(60))).toBe("a minute ago");
    expect(formatChatTime(secondsAgo(30 * 60))).toBe("30 minutes ago");
    expect(formatChatTime(secondsAgo(3599))).toBe("an hour ago"); // dayjs rounds 59m59s up
  });

  it("shows the clock time for earlier today", () => {
    expect(formatChatTime(dayjs(new Date(2026, 5, 15, 9, 5, 0)))).toBe("9:05 AM");
    expect(formatChatTime(dayjs(new Date(2026, 5, 15, 0, 10, 0)))).toBe("12:10 AM");
    expect(formatChatTime(secondsAgo(3600))).toBe("2:30 PM");
  });

  it("prefixes yesterday's clock time with 'Yesterday'", () => {
    expect(formatChatTime(dayjs(new Date(2026, 5, 14, 23, 59, 0)))).toBe("Yesterday 11:59 PM");
    expect(formatChatTime(dayjs(new Date(2026, 5, 14, 0, 0, 0)))).toBe("Yesterday 12:00 AM");
  });

  it("shows month, day and time for earlier days of this year", () => {
    expect(formatChatTime(dayjs(new Date(2026, 5, 13, 10, 5, 0)))).toBe("Jun 13 10:05 AM");
    expect(formatChatTime(dayjs(new Date(2026, 0, 1, 13, 0, 0)))).toBe("Jan 1 1:00 PM");
  });

  it("adds the year for other years", () => {
    expect(formatChatTime(dayjs(new Date(2025, 11, 31, 22, 15, 0)))).toBe("Dec 31, 2025 10:15 PM");
  });
});

describe("format constants", () => {
  it("the parser lists start with the matching format of the same kind", () => {
    expect(DateParser[0]).toBe(DATE_TIME_FORMAT);
    expect(DateParser).toContain(DATE_FORMAT);
    expect(TimeParser).toContain(TIME_FORMAT);
  });

  it("DateParser parses every supported text form of the same day with dayjs strict parsing", () => {
    const day = dayjs("2026-02-03", DATE_FORMAT);
    for (const text of ["2026-02-03", "02/03/2026", "2/3/2026"]) {
      expect(dayjs(text, DateParser, true).isSame(day, "day")).toBe(true);
    }
    expect(dayjs("2026-02-03 04:05:06", DateParser, true).format(DATE_TIME_FORMAT)).toBe("2026-02-03 04:05:06");
  });

  it("DateParser rejects text that is no supported form", () => {
    expect(dayjs("03.02.2026", DateParser, true).isValid()).toBe(false);
  });
});
