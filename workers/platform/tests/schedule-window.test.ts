import { describe, expect, it } from "vitest";

import {
  computeScheduleWindowKey,
  isTimeOfDay,
  isValidTimeZone,
  scheduleTimeKey,
} from "@kiji-kinetics/agent/schedules/window";

describe("Schedule windows", () => {
  it("computes hourly windows in UTC", () => {
    const spec = { cadence: "hourly", minuteOfHour: 15 } as const;
    expect(computeScheduleWindowKey(spec, Date.UTC(2026, 7, 24, 5, 20))).toBe(
      "2026-08-24T05:15Z/hourly",
    );
    expect(computeScheduleWindowKey(spec, Date.UTC(2026, 7, 24, 5, 10))).toBe(
      "2026-08-24T04:15Z/hourly",
    );
    expect(computeScheduleWindowKey(spec, Date.UTC(2026, 7, 24, 5, 15))).toBe(
      "2026-08-24T05:15Z/hourly",
    );
    expect(
      computeScheduleWindowKey(
        { cadence: "hourly", minuteOfHour: 0 },
        Date.UTC(2026, 7, 24, 0, 0),
      ),
    ).toBe("2026-08-24T00:00Z/hourly");
  });

  it("computes daily windows in the configured timezone", () => {
    const tokyo = {
      cadence: "daily",
      timeOfDay: "07:00",
      timezone: "Asia/Tokyo",
    } as const;
    expect(computeScheduleWindowKey(tokyo, Date.UTC(2026, 7, 24, 21, 59))).toBe(
      "2026-08-24T07:00@Asia/Tokyo/daily",
    );
    expect(computeScheduleWindowKey(tokyo, Date.UTC(2026, 7, 24, 22, 0))).toBe(
      "2026-08-25T07:00@Asia/Tokyo/daily",
    );
  });

  it("crosses month boundaries without backfill drift", () => {
    const utc = {
      cadence: "daily",
      timeOfDay: "23:30",
      timezone: "UTC",
    } as const;
    expect(computeScheduleWindowKey(utc, Date.UTC(2026, 8, 1, 0, 10))).toBe(
      "2026-08-31T23:30@UTC/daily",
    );
  });

  it("stays on the correct local date across the spring DST transition", () => {
    const newYork = {
      cadence: "daily",
      timeOfDay: "02:30",
      timezone: "America/New_York",
    } as const;
    expect(computeScheduleWindowKey(newYork, Date.UTC(2026, 2, 8, 7, 30))).toBe(
      "2026-03-08T02:30@America/New_York/daily",
    );
    expect(computeScheduleWindowKey(newYork, Date.UTC(2026, 2, 8, 6, 0))).toBe(
      "2026-03-07T02:30@America/New_York/daily",
    );
  });

  it("computes weekly windows against the local weekday", () => {
    const spec = {
      cadence: "weekly",
      weekday: "mon",
      timeOfDay: "07:00",
      timezone: "Asia/Tokyo",
    } as const;
    expect(computeScheduleWindowKey(spec, Date.UTC(2026, 7, 23, 22, 0))).toBe(
      "2026-08-24T07:00@Asia/Tokyo/weekly",
    );
    expect(computeScheduleWindowKey(spec, Date.UTC(2026, 7, 23, 21, 59))).toBe(
      "2026-08-17T07:00@Asia/Tokyo/weekly",
    );
    expect(computeScheduleWindowKey(spec, Date.UTC(2026, 7, 26, 12, 0))).toBe(
      "2026-08-24T07:00@Asia/Tokyo/weekly",
    );
  });

  it("derives stable time keys per configured time", () => {
    expect(scheduleTimeKey({ cadence: "hourly", minuteOfHour: 5 })).toBe(
      "hourly@:05",
    );
    expect(
      scheduleTimeKey({
        cadence: "daily",
        timeOfDay: "07:00",
        timezone: "Asia/Tokyo",
      }),
    ).toBe("daily@07:00@Asia/Tokyo");
    expect(
      scheduleTimeKey({
        cadence: "weekly",
        weekday: "fri",
        timeOfDay: "18:30",
        timezone: "UTC",
      }),
    ).toBe("weekly@fri@18:30@UTC");
  });

  it("validates times and timezones exactly", () => {
    expect(isTimeOfDay("07:00")).toBe(true);
    expect(isTimeOfDay("23:59")).toBe(true);
    expect(isTimeOfDay("24:00")).toBe(false);
    expect(isTimeOfDay("7:00")).toBe(false);
    expect(isValidTimeZone("Asia/Tokyo")).toBe(true);
    expect(isValidTimeZone("Not/AZone")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
  });
});
