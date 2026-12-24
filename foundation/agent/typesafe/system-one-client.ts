import { RequestDeadline } from "@kiji-kinetics/kernel/request-deadline";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  isNonNegativeInteger,
  isRecord,
  retryAfterMs,
} from "@kiji-kinetics/std";
import type { ClassifierBackend } from "./credential";
import { parseSystemOneJson } from "./response-json";

const SYSTEM_ONE_URL = "https://api.typesafe.ai/v1/systemone";
const VERTEX_DECISIONS_URL =
  "https://aiplatform.googleapis.com/v1beta1/decisions";
const GEMINI_DECISIONS_URL =
  "https://generativelanguage.googleapis.com/v1beta/decisions";
const GEMINI_DECISION_MODEL = "gemini-decision-2";
const MAX_RESPONSE_BYTES = 32_768;
export const SYSTEM_ONE_MAX_REQUEST_BYTES = 24_576;

/**
 * What the selected classifier backend bills per million input tokens (output
 * tokens cost $0 on all backends):
 * - TypeSafe Jev 1.13: $0.042 / 1M input tokens
 * - Google Decisions API `gemini-decision-2` (Gemini API or Vertex AI): $0.10 / 1M input tokens
 */
export function jevInputCostMicrousd(
  inputTokens: number,
  backend: ClassifierBackend = "typesafe",
): number {
  const rate = backend === "typesafe" ? 0.042 : 0.1;
  return Math.ceil(inputTokens * rate);
}

/** The wait after a 429 with no usable `Retry-After` header. */
const RATE_LIMIT_RETRY_MS = 60_000;

export type JevError = Readonly<{
  code:
    | "jev_credential_unavailable"
    | "jev_credential_rejected"
    | "jev_budget_exhausted"
    | "jev_input_invalid"
    | "jev_cancelled"
    | "jev_unavailable"
    | "jev_rate_limited"
    | "jev_response_invalid";
  /** With `jev_rate_limited`: the wait that the provider asked for. */
  retryAfterMs?: number;
}>;

/** Transport only. The owning feature authorizes egress and builds/parses its contract. */
export async function postSystemOne(input: {
  readonly backend?: ClassifierBackend;
  readonly apiKey: string;
  readonly body: string;
  readonly timeoutMs: number;
  readonly signal: AbortSignal;
  readonly fetcher: typeof fetch;
}): Promise<Result<unknown, JevError>> {
  const apiKey = input.apiKey.trim();
  if (!validJevApiKey(apiKey)) return failure("jev_credential_unavailable");
  if (
    !Number.isSafeInteger(input.timeoutMs) ||
    input.timeoutMs < 1 ||
    input.timeoutMs > 10_000 ||
    new TextEncoder().encode(input.body).byteLength >
      SYSTEM_ONE_MAX_REQUEST_BYTES
  ) {
    return failure("jev_input_invalid");
  }
  if (input.signal.aborted) return failure("jev_cancelled");
  const backend: ClassifierBackend = input.backend ?? "typesafe";
  const prepared = prepareProviderRequest(backend, apiKey, input.body);
  if (!prepared.ok) return prepared;
  // The deadline ends with the request, so it keeps no Actor awake.
  const deadline = new RequestDeadline(input.timeoutMs, input.signal);
  const signal = deadline.signal;
  const fetcher = input.fetcher;
  try {
    const response = await fetcher(prepared.value.url, {
      method: "POST",
      redirect: "manual",
      signal,
      headers: prepared.value.headers,
      body: prepared.value.body,
    });
    if (!response.ok) {
      logProviderFailure({ kind: "http_error", status: response.status });
      await response.body?.cancel();
      if (response.status === 401 || response.status === 403) {
        return failure("jev_credential_rejected");
      }
      if (response.status === 402) return failure("jev_budget_exhausted");
      // Provider did not run the call: the caller may try it again later.
      if (response.status === 429)
        return {
          ok: false,
          error: {
            code: "jev_rate_limited",
            retryAfterMs: retryAfterMs(
              response.headers.get("retry-after"),
              RATE_LIMIT_RETRY_MS,
            ),
          },
        };
      return failure("jev_unavailable");
    }
    const parsed = await readResponse(response, signal);
    if (!parsed.ok) return parsed;
    return backend === "typesafe"
      ? parsed
      : normalizeGeminiDecisionResponse(
          parsed.value,
          prepared.value.requestedModel,
        );
  } catch {
    // Provider bodies and exception messages may contain input or credentials.
    logProviderFailure({ kind: signal.aborted ? "cancelled" : "fetch_error" });
    return failure(signal.aborted ? "jev_cancelled" : "jev_unavailable");
  } finally {
    deadline.end();
  }
}

type PreparedClassifierRequest = Readonly<{
  url: string;
  headers: Readonly<Record<string, string>>;
  body: string;
  requestedModel: string;
}>;

function prepareProviderRequest(
  backend: ClassifierBackend,
  apiKey: string,
  body: string,
): Result<PreparedClassifierRequest, JevError> {
  if (backend === "typesafe") {
    return {
      ok: true,
      value: {
        url: SYSTEM_ONE_URL,
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
        },
        body,
        requestedModel: "",
      },
    };
  }
  try {
    const parsed = parseSystemOneJson(body);
    if (
      !isRecord(parsed) ||
      typeof parsed.model !== "string" ||
      !isRecord(parsed.questions) ||
      parsed.state === undefined
    ) {
      return failure("jev_input_invalid");
    }
    const decisionBody = JSON.stringify({
      model: GEMINI_DECISION_MODEL,
      input:
        typeof parsed.state === "string"
          ? parsed.state
          : JSON.stringify(parsed.state),
      questions: parsed.questions,
    });
    return {
      ok: true,
      value: {
        url:
          backend === "google_vertex"
            ? VERTEX_DECISIONS_URL
            : GEMINI_DECISIONS_URL,
        headers: {
          "x-goog-api-key": apiKey,
          "content-type": "application/json",
        },
        body: decisionBody,
        requestedModel: parsed.model,
      },
    };
  } catch {
    return failure("jev_input_invalid");
  }
}

/**
 * Translates Google Decisions API response (`usageMetadata`) into the shared
 * System One response envelope so every caller uses one parser and ledger.
 */
function normalizeGeminiDecisionResponse(
  raw: unknown,
  requestedModel: string,
): Result<unknown, JevError> {
  if (
    !isRecord(raw) ||
    !isRecord(raw.answers) ||
    !isRecord(raw.usageMetadata) ||
    !isNonNegativeInteger(raw.usageMetadata.promptTokenCount)
  ) {
    return failure("jev_response_invalid");
  }
  const candidatesTokenCount = raw.usageMetadata.candidatesTokenCount;
  const outputTokens =
    candidatesTokenCount === undefined
      ? 0
      : isNonNegativeInteger(candidatesTokenCount)
        ? candidatesTokenCount
        : null;
  if (outputTokens === null) return failure("jev_response_invalid");
  return {
    ok: true,
    value: {
      model: requestedModel,
      answers: raw.answers,
      usage: {
        input_tokens: raw.usageMetadata.promptTokenCount,
        output_tokens: outputTokens,
      },
    },
  };
}

type ProviderFailureDiagnostic =
  | Readonly<{ kind: "http_error"; status: number }>
  | Readonly<{ kind: "cancelled" | "fetch_error" }>;

function logProviderFailure(diagnostic: ProviderFailureDiagnostic): void {
  console.error(
    JSON.stringify({ event: "jev_provider_request_failed", ...diagnostic }),
  );
}

export function validJevApiKey(value: string): boolean {
  return /^[\x21-\x7e]{20,4096}$/.test(value);
}

async function readResponse(
  response: Response,
  signal: AbortSignal,
): Promise<Result<unknown, JevError>> {
  if (response.body === null) return failure("jev_response_invalid");
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false });
  let bytes = 0;
  let text = "";
  try {
    while (true) {
      signal.throwIfAborted();
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES) return failure("jev_response_invalid");
      text += decoder.decode(chunk.value, { stream: true });
    }
    text += decoder.decode();
    return { ok: true, value: parseSystemOneJson(text) };
  } catch {
    return failure(signal.aborted ? "jev_cancelled" : "jev_response_invalid");
  } finally {
    await reader.cancel().catch(ignoreCancellationFailure);
    reader.releaseLock();
  }
}

function ignoreCancellationFailure(): void {}

function failure(code: JevError["code"]): Result<never, JevError> {
  return { ok: false, error: { code } };
}
