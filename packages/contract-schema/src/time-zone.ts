/**
 * The one check of an IANA time zone name, such as `Asia/Tokyo`. The shop
 * hours, the commerce engine, the Register receipt, the agent schedules and
 * Memory read it here.
 */

/** True for an IANA time zone that this runtime knows. */
export function isKnownTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** A stored or sent time zone: a known name of 1 to 64 characters. */
export function isTimeZoneName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 64 &&
    isKnownTimeZone(value)
  );
}
