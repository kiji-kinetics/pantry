// Who calls the café's admin routes beside the operator: Pantry's installation
// and another installed app with every scope. The journeys of Pantry's own
// records check what each one may write.
import {
  COMMERCE_API_SCOPES,
  CommerceAdminClient,
  type CommerceClientResult,
} from "@kiji-kinetics/commerce-client";

import { BASE_URL, installApp, type startBackend } from "./journey-support.ts";

type Backend = Awaited<ReturnType<typeof startBackend>>;
type Callers = Readonly<Record<string, CommerceAdminClient>>;
type Attempts = readonly (readonly [
  string,
  Promise<CommerceClientResult<unknown>>,
])[];

const REFUSED = "refused with 403: Only Pantry may make this change";

/** Pantry's app installation and the callers that are not Pantry. */
export async function startCallers(backend: Backend) {
  const { admin } = backend;
  const client = (token: string) =>
    new CommerceAdminClient({
      baseUrl: BASE_URL,
      serviceToken: token,
      fetch: backend.fetch,
    });
  const install = async (appId: string) =>
    client(await installApp(admin, appId, COMMERCE_API_SCOPES));
  return {
    pantry: await install("pantry"),
    others: { otherApp: await install("partner_console") },
  };
}

/** What each caller's attempts answer, by the caller and the attempt. */
export async function eachCaller(
  callers: Callers,
  attempts: (caller: CommerceAdminClient) => Attempts,
): Promise<Record<string, Record<string, string>>> {
  const answers: Record<string, Record<string, string>> = {};
  for (const [name, caller] of Object.entries(callers)) {
    const answered: Record<string, string> = {};
    for (const [attempt, pending] of attempts(caller))
      answered[attempt] = answer(await pending);
    answers[name] = answered;
  }
  return answers;
}

function answer(result: CommerceClientResult<unknown>): string {
  if (result.ok) return "answered";
  return result.error.kind === "http"
    ? `refused with ${result.error.status}: ${result.error.message}`
    : result.error.kind;
}

/** The answers of `eachCaller` when every attempt of every caller is refused. */
export function allRefused(
  callers: Callers,
  attempts: readonly string[],
): Record<string, Record<string, string>> {
  const refused = Object.fromEntries(attempts.map((name) => [name, REFUSED]));
  return Object.fromEntries(
    Object.keys(callers).map((name) => [name, refused]),
  );
}
