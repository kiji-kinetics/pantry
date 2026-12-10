// The app installation token of one set of books (Plan 110). As in the
// commerce engine, the token is derived from the operator token and the facts
// of the installation, so an operator-run app (Pantry) computes it again and
// stores nothing. The token of one set of books opens no other: its id and its
// signature name the books.
import { encodeBase64Url, sha256Hex } from "@kiji-kinetics/std";

export const LEDGER_APP_TOKEN_PREFIX = "ula";

export type LedgerInstallation = Readonly<{
  appId: string;
  booksId: string;
  externalReference: string;
}>;

/** The credential id of one app's installation on one set of books. */
export async function ledgerAppInstallationId(
  appId: string,
  booksId: string,
): Promise<string> {
  return (
    await sha256Hex(`ledger.app-installation.v1\n${appId}\n${booksId}`)
  ).slice(0, 24);
}

/** The text that an installation token signs. */
export function ledgerAppTokenMessage(
  installation: LedgerInstallation,
): string {
  return `ledger.app-token.v1\n${installation.appId}\n${installation.booksId}\n${installation.externalReference}`;
}

/** The bearer token of one app's installation on one set of books. */
export async function ledgerAppInstallationToken(
  operatorToken: string,
  installation: LedgerInstallation,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(operatorToken),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const secret = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(ledgerAppTokenMessage(installation)),
  );
  const id = await ledgerAppInstallationId(
    installation.appId,
    installation.booksId,
  );
  return `${LEDGER_APP_TOKEN_PREFIX}_${id}_${encodeBase64Url(new Uint8Array(secret))}`;
}

const encoder = new TextEncoder();
