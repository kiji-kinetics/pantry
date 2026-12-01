import type { Result } from "@kiji-kinetics/kernel/result";
import { isNonBlankString, isRecord } from "@kiji-kinetics/std";

const SHEETS_API_URL = "https://sheets.googleapis.com/v4/spreadsheets";

export type GoogleSpreadsheetMetadata = Readonly<{
  spreadsheetId: string;
  spreadsheetUrl: string;
  title: string;
  sheetIdsByTitle: Readonly<Record<string, number>>;
}>;

export type GoogleSheetsProtocolError =
  | Readonly<{
      code: "gsheets_transport_unavailable";
      retryable: true;
    }>
  | Readonly<{
      code: "gsheets_http_rejected";
      status: number;
      detail: string | null;
      retryable: boolean;
    }>
  | Readonly<{
      code: "gsheets_response_invalid";
      retryable: false;
    }>;

/**
 * Extracts a Google Spreadsheet ID from either a full docs.google.com URL or a
 * raw spreadsheet ID string, or returns null when invalid.
 */
export function extractGoogleSpreadsheetId(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  const urlMatch = /\/spreadsheets\/d\/([A-Za-z0-9_-]{15,120})/u.exec(trimmed);
  if (urlMatch?.[1] !== undefined) {
    return urlMatch[1];
  }
  return /^[A-Za-z0-9_-]{15,120}$/u.test(trimmed) ? trimmed : null;
}

function googleSpreadsheetUrl(spreadsheetId: string): string {
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/edit`;
}

export async function createGoogleSpreadsheet(
  input: Readonly<{
    accessToken: string;
    title: string;
    sheetTitles: readonly string[];
    locale?: string;
    timeZone?: string;
    fetcher: typeof fetch;
  }>,
): Promise<Result<GoogleSpreadsheetMetadata, GoogleSheetsProtocolError>> {
  const payload = {
    properties: {
      title: input.title,
      locale: input.locale ?? "en_US",
      timeZone: input.timeZone ?? "Asia/Tokyo",
    },
    sheets: input.sheetTitles.map((title) => ({
      properties: { title },
    })),
  };
  const response = await callSheetsApi(input.fetcher, SHEETS_API_URL, {
    method: "POST",
    accessToken: input.accessToken,
    body: JSON.stringify(payload),
  });
  if (!response.ok) return response;
  return parseSpreadsheetMetadata(await readJson(response.value));
}

export async function readGoogleSpreadsheetMetadata(
  input: Readonly<{
    accessToken: string;
    spreadsheetId: string;
    fetcher: typeof fetch;
  }>,
): Promise<Result<GoogleSpreadsheetMetadata, GoogleSheetsProtocolError>> {
  const url = new URL(
    `${SHEETS_API_URL}/${encodeURIComponent(input.spreadsheetId)}`,
  );
  url.searchParams.set(
    "fields",
    "spreadsheetId,spreadsheetUrl,properties.title,sheets(properties(sheetId,title))",
  );
  const response = await callSheetsApi(input.fetcher, url.toString(), {
    method: "GET",
    accessToken: input.accessToken,
  });
  if (!response.ok) return response;
  return parseSpreadsheetMetadata(await readJson(response.value));
}

export async function batchUpdateGoogleSpreadsheet(
  input: Readonly<{
    accessToken: string;
    spreadsheetId: string;
    requests: readonly Record<string, unknown>[];
    fetcher: typeof fetch;
  }>,
): Promise<Result<Record<string, unknown>, GoogleSheetsProtocolError>> {
  if (input.requests.length === 0) {
    return { ok: true, value: {} };
  }
  const url = `${SHEETS_API_URL}/${encodeURIComponent(input.spreadsheetId)}:batchUpdate`;
  const response = await callSheetsApi(input.fetcher, url, {
    method: "POST",
    accessToken: input.accessToken,
    body: JSON.stringify({ requests: input.requests }),
  });
  if (!response.ok) return response;
  const raw = await readJson(response.value);
  return isRecord(raw)
    ? { ok: true, value: raw }
    : {
        ok: false,
        error: { code: "gsheets_response_invalid", retryable: false },
      };
}

export async function batchWriteGoogleSheetValues(
  input: Readonly<{
    accessToken: string;
    spreadsheetId: string;
    data: readonly Readonly<{
      range: string;
      values: readonly (readonly (string | number | boolean)[])[];
    }>[];
    fetcher: typeof fetch;
  }>,
): Promise<Result<void, GoogleSheetsProtocolError>> {
  const url = `${SHEETS_API_URL}/${encodeURIComponent(input.spreadsheetId)}/values:batchUpdate`;
  const response = await callSheetsApi(input.fetcher, url, {
    method: "POST",
    accessToken: input.accessToken,
    body: JSON.stringify({
      valueInputOption: "USER_ENTERED",
      data: input.data,
    }),
  });
  if (!response.ok) return response;
  return { ok: true, value: undefined };
}

export async function batchClearGoogleSheetRanges(
  input: Readonly<{
    accessToken: string;
    spreadsheetId: string;
    ranges: readonly string[];
    fetcher: typeof fetch;
  }>,
): Promise<Result<void, GoogleSheetsProtocolError>> {
  if (input.ranges.length === 0) {
    return { ok: true, value: undefined };
  }
  const url = `${SHEETS_API_URL}/${encodeURIComponent(input.spreadsheetId)}/values:batchClear`;
  const response = await callSheetsApi(input.fetcher, url, {
    method: "POST",
    accessToken: input.accessToken,
    body: JSON.stringify({ ranges: input.ranges }),
  });
  if (!response.ok) return response;
  return { ok: true, value: undefined };
}

export async function batchReadGoogleSheetValues(
  input: Readonly<{
    accessToken: string;
    spreadsheetId: string;
    ranges: readonly string[];
    fetcher: typeof fetch;
  }>,
): Promise<
  Result<
    Readonly<Record<string, readonly (readonly unknown[])[]>>,
    GoogleSheetsProtocolError
  >
> {
  const url = new URL(
    `${SHEETS_API_URL}/${encodeURIComponent(input.spreadsheetId)}/values:batchGet`,
  );
  url.searchParams.set("valueRenderOption", "UNFORMATTED_VALUE");
  for (const range of input.ranges) {
    url.searchParams.append("ranges", range);
  }
  const response = await callSheetsApi(input.fetcher, url.toString(), {
    method: "GET",
    accessToken: input.accessToken,
  });
  if (!response.ok) return response;
  const raw = await readJson(response.value);
  if (!isRecord(raw) || !Array.isArray(raw.valueRanges)) {
    return {
      ok: false,
      error: { code: "gsheets_response_invalid", retryable: false },
    };
  }
  const byTab: Record<string, readonly (readonly unknown[])[]> = {};
  for (let i = 0; i < raw.valueRanges.length; i += 1) {
    const entry = raw.valueRanges[i];
    if (!isRecord(entry)) continue;
    const requestedRange = input.ranges[i] ?? "";
    const tabName = tabNameFromRange(
      typeof entry.range === "string" ? entry.range : requestedRange,
    );
    const values = Array.isArray(entry.values)
      ? entry.values.filter((row): row is readonly unknown[] =>
          Array.isArray(row),
        )
      : [];
    if (tabName.length > 0) {
      byTab[tabName] = values;
    }
  }
  return { ok: true, value: byTab };
}

function tabNameFromRange(range: string): string {
  const bang = range.indexOf("!");
  const raw = bang >= 0 ? range.slice(0, bang) : range;
  return raw.replace(/^'+|'+$/gu, "").replaceAll("''", "'");
}

function parseSpreadsheetMetadata(
  raw: unknown,
): Result<GoogleSpreadsheetMetadata, GoogleSheetsProtocolError> {
  if (!isRecord(raw) || !isNonBlankString(raw.spreadsheetId)) {
    return {
      ok: false,
      error: { code: "gsheets_response_invalid", retryable: false },
    };
  }
  const props = isRecord(raw.properties) ? raw.properties : null;
  const title =
    props !== null && isNonBlankString(props.title)
      ? props.title
      : "Kiji Pantry — Financial Projections";
  const url = isNonBlankString(raw.spreadsheetUrl)
    ? raw.spreadsheetUrl
    : googleSpreadsheetUrl(raw.spreadsheetId);
  const sheetIdsByTitle: Record<string, number> = {};
  if (Array.isArray(raw.sheets)) {
    for (const sheet of raw.sheets) {
      if (!isRecord(sheet) || !isRecord(sheet.properties)) continue;
      const sProps = sheet.properties;
      if (
        typeof sProps.sheetId === "number" &&
        Number.isSafeInteger(sProps.sheetId) &&
        isNonBlankString(sProps.title)
      ) {
        sheetIdsByTitle[sProps.title] = sProps.sheetId;
      }
    }
  }
  return {
    ok: true,
    value: {
      spreadsheetId: raw.spreadsheetId,
      spreadsheetUrl: url,
      title,
      sheetIdsByTitle,
    },
  };
}

async function callSheetsApi(
  fetcher: typeof fetch,
  url: string,
  init: Readonly<{
    method: "GET" | "POST";
    accessToken: string;
    body?: string;
  }>,
): Promise<Result<Response, GoogleSheetsProtocolError>> {
  let response: Response;
  try {
    response = await fetcher(url, {
      method: init.method,
      headers: {
        authorization: `Bearer ${init.accessToken}`,
        ...(init.body !== undefined
          ? { "content-type": "application/json" }
          : {}),
      },
      ...(init.body !== undefined ? { body: init.body } : {}),
    });
  } catch {
    return {
      ok: false,
      error: { code: "gsheets_transport_unavailable", retryable: true },
    };
  }
  if (!response.ok) {
    const raw = await readJson(response);
    const detail =
      isRecord(raw) &&
      isRecord(raw.error) &&
      isNonBlankString(raw.error.message)
        ? raw.error.message
        : null;
    return {
      ok: false,
      error: {
        code: "gsheets_http_rejected",
        status: response.status,
        detail,
        retryable:
          response.status === 408 ||
          response.status === 425 ||
          response.status === 429 ||
          response.status >= 500,
      },
    };
  }
  return { ok: true, value: response };
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}
