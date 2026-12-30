import { Type } from "typebox";

declare const URL: new (input: string) => { protocol: string };

export const normalizedTextSchema = Type.String({
  minLength: 1,
  pattern: "^(?!\\s)[\\s\\S]*(?<!\\s)$",
});

export function boundedTextSchema(maxLength: number) {
  return Type.Refine(
    normalizedTextSchema,
    fitsUtf16Length.bind(null, maxLength),
    tooLongError.bind(null, maxLength),
  );
}

function fitsUtf16Length(maxLength: number, value: string): boolean {
  return value.length <= maxLength;
}

function tooLongError(maxLength: number): string {
  return `must be at most ${maxLength} characters`;
}

export const sha256HexSchema = Type.String({ pattern: "^[a-f0-9]{64}$" });

export const currencyCodeTextSchema = Type.String({ pattern: "^[A-Z]{3}$" });

export const countryCodeTextSchema = Type.String({ pattern: "^[A-Z]{2}$" });

export const hsCodeSchema = Type.String({ pattern: "^\\d{6,10}$" });

export const utcTimestampSchema = Type.Refine(
  normalizedTextSchema,
  isUtcTimestamp,
  utcTimestampError,
);

export const clockTimeSchema = Type.String({
  pattern: "^([01]\\d|2[0-3]):[0-5]\\d$",
});

export const httpsUrlSchema = Type.Refine(
  normalizedTextSchema,
  isHttpsUrl,
  httpsUrlError,
);

function isUtcTimestamp(value: string): boolean {
  return value.endsWith("Z") && !Number.isNaN(Date.parse(value));
}

function utcTimestampError(): string {
  return "must be an RFC 3339 UTC timestamp";
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function httpsUrlError(): string {
  return "must be an HTTPS URL";
}
