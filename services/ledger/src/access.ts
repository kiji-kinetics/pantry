// Who may call a route of one set of books (Plan 110). The operator token
// opens every route. An app installation token opens the routes of its
// scopes on its own books only: its installation lives in the books' own
// SQLite, so another object never finds it, and its signature names the books.
import { timingSafeEqual } from "node:crypto";

import {
  LEDGER_APP_TOKEN_PREFIX,
  ledgerAppInstallationToken,
} from "@kiji-kinetics/ledger-client";
import type {
  LedgerRefusal,
  LedgerRouteAccess,
} from "@kiji-kinetics/ledger-contracts";

import type { LedgerInstallationRow } from "./books.ts";

export type LedgerCaller =
  | Readonly<{ kind: "operator" }>
  | Readonly<{ kind: "app"; installation: LedgerInstallationRow }>;

const encoder = new TextEncoder();

export function sameSecret(left: string, right: string): boolean {
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function bearerToken(request: Request): string | undefined {
  const header = request.headers.get("authorization");
  const match = header === null ? null : /^Bearer (\S+)$/u.exec(header);
  return match?.[1];
}

/** The installation id that an app token names, or undefined. */
export function tokenInstallationId(token: string): string | undefined {
  const match = new RegExp(
    `^${LEDGER_APP_TOKEN_PREFIX}_([0-9a-f]{24})_[A-Za-z0-9_-]+$`,
    "u",
  ).exec(token);
  return match?.[1];
}

export async function authorize(
  input: Readonly<{
    token: string | undefined;
    operatorToken: string;
    booksId: string;
    access: LedgerRouteAccess;
    installation: (installationId: string) => LedgerInstallationRow | undefined;
  }>,
): Promise<
  | Readonly<{ ok: true; caller: LedgerCaller }>
  | Readonly<{ ok: false; refusal: LedgerRefusal }>
> {
  const { token } = input;
  if (token === undefined || input.operatorToken === "")
    return {
      ok: false,
      refusal: { code: "unauthorized", message: "A bearer token is needed" },
    };
  if (sameSecret(token, input.operatorToken))
    return { ok: true, caller: { kind: "operator" } };
  const installationId = tokenInstallationId(token);
  const installation =
    installationId === undefined
      ? undefined
      : input.installation(installationId);
  if (installation === undefined)
    return {
      ok: false,
      refusal: {
        code: "unauthorized",
        message: "The token opens no books here",
      },
    };
  const expected = await ledgerAppInstallationToken(input.operatorToken, {
    appId: installation.appId,
    booksId: input.booksId,
    externalReference: installation.externalReference,
  });
  if (!sameSecret(token, expected))
    return {
      ok: false,
      refusal: {
        code: "unauthorized",
        message: "The token opens no books here",
      },
    };
  if (
    input.access === "operator" ||
    !installation.scopes.includes(input.access)
  )
    return {
      ok: false,
      refusal: {
        code: "forbidden",
        message: `The route needs ${input.access}`,
      },
    };
  return { ok: true, caller: { kind: "app", installation } };
}
