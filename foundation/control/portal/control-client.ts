import { isRecord } from "@kiji-kinetics/std";
import {
  DEFAULT_LANGUAGE,
  isLanguage,
  type Language,
} from "@kiji-kinetics/std/language";
import {
  CONTROL_ERROR_TEXTS,
  controlApiProblemMessage,
  parseControlApiProblem,
  type ControlErrorKind,
} from "@kiji-kinetics/control-api/portal/errors";

export type ControlMutationIntent =
  | string
  | Readonly<{
      kind: "prepared";
      idempotencyKey: string;
      keepalive?: boolean;
    }>;

export class ControlApiError extends Error {
  readonly kind: ControlErrorKind;
  readonly details: unknown;
  readonly status: number | null;

  constructor(
    message: string,
    kind: ControlErrorKind,
    details: unknown = null,
    status: number | null = null,
  ) {
    super(message);
    this.kind = kind;
    this.details = details;
    this.status = status;
  }
}

export function controlRefusalCode(error: unknown): string | null {
  if (!(error instanceof ControlApiError)) return null;
  const details = error.details;
  return typeof details === "object" &&
    details !== null &&
    "error" in details &&
    typeof details.error === "string"
    ? details.error
    : null;
}

type SharedRead = {
  readonly response: Promise<unknown>;
  readonly early: boolean;
  claimed: boolean;
  settled: boolean;
};

const sharedReads = new Map<string, SharedRead>();
const EARLY_READ_LIFETIME_MS = 10_000;
const SHARED_MOUNT_MS = 2_000;

const OFFERED_READ_LIFETIME_MS = 5_000;

const lastReads = new Map<string, unknown>();
const LAST_READ_LIMIT = 64;

export function controlRead(
  path: string,
  signal?: AbortSignal,
): Promise<unknown> {
  if (signal !== undefined) return readControlJson(path, signal);
  const shared = sharedReads.get(path);
  if (shared === undefined) return shareControlRead(path, false);
  if (shared.settled && !shared.claimed)
    setTimeout(dropSharedRead, SHARED_MOUNT_MS, path, shared);
  shared.claimed = true;
  return shared.response;
}

export function startControlRead(path: string): void {
  if (!sharedReads.has(path)) shareControlRead(path, true).catch(ignore);
}

export function lastControlRead(path: string): unknown {
  return lastReads.get(path);
}

const forgetters = new Set<() => void>();

export function forgetWithControlReads(forget: () => void): void {
  forgetters.add(forget);
}

export function forgetControlReads(): void {
  sharedReads.clear();
  lastReads.clear();
  earlySession = null;
  for (const forget of forgetters) forget();
}

function shareControlRead(path: string, early: boolean): Promise<unknown> {
  const read: SharedRead = {
    response: readControlJson(path),
    early,
    claimed: false,
    settled: false,
  };
  sharedReads.set(path, read);
  const settle = (): void => {
    read.settled = true;
    if (sharedReads.get(path) !== read) return;
    if (!read.early || read.claimed) sharedReads.delete(path);
    else setTimeout(dropSharedRead, EARLY_READ_LIFETIME_MS, path, read);
  };
  read.response.then(
    (value) => {
      if (sharedReads.get(path) === read) rememberLastRead(path, value);
      settle();
    },
    () => {
      lastReads.delete(path);
      settle();
    },
  );
  return read.response;
}

export function offerControlRead(path: string, value: unknown): void {
  const read: SharedRead = {
    response: Promise.resolve(value),
    early: true,
    claimed: false,
    settled: true,
  };
  sharedReads.set(path, read);
  setTimeout(dropSharedRead, OFFERED_READ_LIFETIME_MS, path, read);
}

function dropSharedRead(path: string, read: SharedRead): void {
  if (sharedReads.get(path) === read) sharedReads.delete(path);
}

function rememberLastRead(path: string, value: unknown): void {
  lastReads.delete(path);
  lastReads.set(path, value);
  const oldest = lastReads.keys().next();
  if (lastReads.size > LAST_READ_LIMIT && oldest.done !== true)
    lastReads.delete(oldest.value);
}

async function readControlJson(
  path: string,
  signal?: AbortSignal,
): Promise<unknown> {
  return responseJson(
    await fetch(path, { headers: { accept: "application/json" }, signal }),
  );
}

function ignore(): void {}

let earlySession: Promise<Response> | null = null;

function fetchControlSession(): Promise<Response> {
  return fetch("/v1/control/session", {
    headers: { accept: "application/json" },
  });
}

export function startControlSessionRead(): void {
  earlySession = fetchControlSession();
  earlySession.catch(ignore);
}

export function readControlSession(): Promise<Response> {
  const early = earlySession;
  earlySession = null;
  return early ?? fetchControlSession();
}

export function controlRefusal(
  error: unknown,
): Readonly<{ status: number; body: unknown }> | null {
  return error instanceof ControlApiError &&
    error.status !== null &&
    error.details !== null
    ? { status: error.status, body: error.details }
    : null;
}

export function refusalMessage(error: unknown): string | null {
  return error instanceof ControlApiError &&
    isRecord(error.details) &&
    typeof error.details.message === "string" &&
    error.details.message.length > 0
    ? error.details.message
    : null;
}

export type ControlAnswer = Readonly<{
  ok: boolean;
  status: number | null;
  body: unknown;
}>;

export function controlAnswer(
  request: Promise<unknown>,
): Promise<ControlAnswer> {
  return request.then(
    (body) => ({ ok: true, status: null, body }),
    (error: unknown) =>
      error instanceof ControlApiError
        ? { ok: false, status: error.status, body: error.details }
        : { ok: false, status: null, body: null },
  );
}

export function refusedBody(error: unknown): unknown {
  const refused = controlRefusal(error);
  if (refused === null) throw error;
  return refused.body;
}

function browserDocument(): Record<string, unknown> | null {
  const found: unknown = Reflect.get(globalThis, "document");
  return isRecord(found) ? found : null;
}

function documentLanguage(): Language {
  const root = browserDocument()?.documentElement;
  const lang = isRecord(root) ? root.lang : null;
  return isLanguage(lang) ? lang : DEFAULT_LANGUAGE;
}

export async function responseJson(response: Response): Promise<unknown> {
  let raw: unknown = null;
  try {
    raw = await response.json();
  } catch {
    raw = null;
  }
  const language = documentLanguage();
  if (!response.ok) {
    const problem = parseControlApiProblem(raw, language);
    throw new ControlApiError(
      controlApiProblemMessage(problem, language),
      problem.kind,
      raw,
      response.status,
    );
  }
  if (raw === null) {
    throw new ControlApiError(
      CONTROL_ERROR_TEXTS[language].unexpectedResponse,
      "unknown",
    );
  }
  return raw;
}

export async function controlReadIfChanged(
  path: string,
  etag: string,
): Promise<
  | Readonly<{ kind: "unchanged" }>
  | Readonly<{ kind: "changed"; raw: unknown; etag: string | null }>
> {
  const response = await fetch(path, {
    headers: { accept: "application/json", "if-none-match": etag },
  });
  if (response.status === 304) return { kind: "unchanged" };
  const raw = await responseJson(response);
  return { kind: "changed", raw, etag: response.headers.get("etag") };
}

export async function controlSend(
  path: string,
  body: Blob,
  headers: Readonly<Record<string, string>>,
): Promise<unknown> {
  return postOnce(path, body, headers);
}

export async function controlQuery(
  path: string,
  question: unknown,
  signal?: AbortSignal,
): Promise<unknown> {
  return postOnce(
    path,
    JSON.stringify(question),
    { "content-type": "application/json" },
    signal,
  );
}

async function postOnce(
  path: string,
  body: Blob | string,
  headers: Readonly<Record<string, string>>,
  signal?: AbortSignal,
): Promise<unknown> {
  const csrf = readCookie("pantry_csrf");
  return responseJson(
    await fetch(path, {
      method: "POST",
      headers: {
        ...headers,
        ...(csrf === null ? {} : { "x-pantry-csrf": csrf }),
      },
      body,
      signal,
    }),
  );
}

export function controlStream(
  path: string,
  signal?: AbortSignal,
): Promise<Response> {
  return fetch(path, { headers: { accept: "application/x-ndjson" }, signal });
}

export async function controlSignal(
  path: string,
  body: unknown,
  signal?: AbortSignal,
  secret?: string,
): Promise<unknown> {
  const csrf = readCookie("pantry_csrf");
  return responseJson(
    await fetch(path, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        ...(secret === undefined ? {} : { authorization: `Bearer ${secret}` }),
        ...(csrf === null ? {} : { "x-pantry-csrf": csrf }),
      },
      body: JSON.stringify(body),
      signal,
    }),
  );
}

export function controlErrorTexts(): (typeof CONTROL_ERROR_TEXTS)[Language] {
  return CONTROL_ERROR_TEXTS[documentLanguage()];
}

type StoredMutationIntent = {
  readonly fingerprint: string;
  readonly idempotencyKey: string;
};

export async function controlMutation(
  path: string,
  method: "DELETE" | "PATCH" | "POST" | "PUT",
  body: unknown,
  expectedConfigurationVersion?: number,
  mutationIntent?: ControlMutationIntent,
  signal?: AbortSignal,
): Promise<unknown> {
  const csrf = readCookie("pantry_csrf");
  if (csrf === null) {
    throw new Error(controlErrorTexts().sessionExpired);
  }
  const {
    intentKey,
    idempotencyKey,
    keepalive = false,
  } = typeof mutationIntent === "object"
    ? { intentKey: null, ...mutationIntent }
    : storedMutationIntent(
        JSON.stringify({ path, method, body, expectedConfigurationVersion }),
        mutationIntent,
      );
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-pantry-csrf": csrf,
    "idempotency-key": idempotencyKey,
  };
  if (expectedConfigurationVersion !== undefined) {
    headers["x-pantry-configuration-version"] = String(
      expectedConfigurationVersion,
    );
  }
  const request = {
    method,
    headers,
    body: JSON.stringify(body),
    signal,
    ...(keepalive ? { keepalive } : {}),
  };
  const result = await writeThenForgetReads(() => fetch(path, request));
  if (intentKey !== null) clearStoredMutationIntent(intentKey, idempotencyKey);
  return result;
}

function storedMutationIntent(
  fingerprint: string,
  mutationIntent: string | undefined,
): Readonly<{ intentKey: string; idempotencyKey: string; keepalive?: false }> {
  const intentKey = mutationIntent ?? `control:${fingerprint}`;
  const stored = readStoredMutationIntent(intentKey, fingerprint);
  if (stored !== undefined)
    return { intentKey, idempotencyKey: stored.idempotencyKey };
  const idempotencyKey = `portal-${crypto.randomUUID()}`;
  writeStoredMutationIntent(intentKey, { fingerprint, idempotencyKey });
  return { intentKey, idempotencyKey };
}

async function writeThenForgetReads(
  write: () => Promise<Response>,
): Promise<unknown> {
  sharedReads.clear();
  try {
    return await responseJson(await write());
  } finally {
    sharedReads.clear();
  }
}

function readStoredMutationIntent(
  intentKey: string,
  fingerprint: string,
): StoredMutationIntent | undefined {
  try {
    const raw = sessionStorage.getItem(`pantry:mutation:${intentKey}`);
    if (raw === null) return undefined;
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) &&
      parsed.fingerprint === fingerprint &&
      typeof parsed.idempotencyKey === "string"
      ? { fingerprint, idempotencyKey: parsed.idempotencyKey }
      : undefined;
  } catch {
    return undefined;
  }
}

function writeStoredMutationIntent(
  intentKey: string,
  intent: StoredMutationIntent,
): void {
  try {
    sessionStorage.setItem(
      `pantry:mutation:${intentKey}`,
      JSON.stringify(intent),
    );
  } catch {
    return;
  }
}

function clearStoredMutationIntent(
  intentKey: string,
  idempotencyKey: string,
): void {
  try {
    const stored = sessionStorage.getItem(`pantry:mutation:${intentKey}`);
    if (stored === null) return;
    const parsed: unknown = JSON.parse(stored);
    if (isRecord(parsed) && parsed.idempotencyKey === idempotencyKey) {
      sessionStorage.removeItem(`pantry:mutation:${intentKey}`);
    }
  } catch {
    return;
  }
}

export function readCookie(name: string): string | null {
  const cookie = browserDocument()?.cookie;
  if (typeof cookie !== "string") return null;
  for (const part of cookie.split(";")) {
    const separator = part.indexOf("=");
    if (separator > 0 && part.slice(0, separator).trim() === name) {
      return decodeURIComponent(part.slice(separator + 1).trim());
    }
  }
  return null;
}

export async function controlFile(
  path: string,
  signal?: AbortSignal,
): Promise<Blob> {
  const response = await fetch(path, { signal });
  if (!response.ok) await responseJson(response);
  return response.blob();
}

export async function controlUpload(
  path: string,
  form: FormData,
  idempotencyKey: string,
): Promise<unknown> {
  const csrf = readCookie("pantry_csrf");
  if (csrf === null) {
    throw new Error(controlErrorTexts().sessionExpired);
  }
  return writeThenForgetReads(() =>
    fetch(path, {
      method: "POST",
      headers: { "x-pantry-csrf": csrf, "idempotency-key": idempotencyKey },
      body: form,
    }),
  );
}

export function controlWrite(
  path: string,
  method: "DELETE" | "PATCH" | "POST" | "PUT",
  body: unknown,
  signal?: AbortSignal,
): Promise<unknown> {
  return controlMutation(
    path,
    method,
    body,
    undefined,
    freshMutationIntent(),
    signal,
  );
}

export function controlSecretMutation(
  path: string,
  method: "POST" | "PUT",
  body: unknown,
  expectedConfigurationVersion?: number,
): Promise<unknown> {
  return controlMutation(
    path,
    method,
    body,
    expectedConfigurationVersion,
    freshMutationIntent(),
  );
}

function freshMutationIntent(): ControlMutationIntent {
  return { kind: "prepared", idempotencyKey: `portal-${crypto.randomUUID()}` };
}
