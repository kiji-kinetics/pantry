import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import type { Result } from "@kiji-kinetics/kernel/result";
import { roleMayConfigure } from "@kiji-kinetics/tenancy/data/control-plane";
import { readMemberRecord } from "@kiji-kinetics/tool-handlers/agent-tools/member-record-read";

import type { BooksView } from "@kiji-kinetics/area-books-contract/ui/books-view";

import { booksChanged } from "../../actors/books-collaboration-rooms";
import { readBooksView } from "../../books";
import type { BooksFailure, BooksScope } from "../../ledger-scope";
import { BooksRequestError } from "./services";

/** What each turn part of the Books tools shares (Plan 110, Plan 113). */

/** The books of the turn's Organisation; each accepted change tells the open pages. */
export function scopeOf(context: SessionToolContext): BooksScope {
  const scope = context.execution.scope;
  return {
    env: context.env,
    db: scope.database,
    organisationId: scope.organisationId,
    changed: (month) => booksChanged(context.env, scope, month),
  };
}

/** The value of a read of the books, or its refusal in words for the agent. */
export function valueOf<T>(result: Result<T, BooksFailure>): T {
  if (result.ok) return result.value;
  throw new BooksRequestError(
    result.error.code === "books_not_set_up"
      ? "The books are not set up. An admin sets them up on the Books page. Tell the person."
      : result.error.code === "books_unavailable"
        ? "The books do not answer now. Nothing changed. Tell the person to try again later."
        : `The books refused the read: ${result.error.code}. Tell the person.`,
  );
}

/** The refusal of a person who is not an admin or the owner. */
export function adminOnly(
  act: string,
  outcome: "Nothing changed" | "Nothing was read",
): string {
  return `Only an admin or the owner can ${act}, and the person who asked cannot. ${outcome}. Tell the person; do not ask for a permission or retry.`;
}

/**
 * One read of the books for the agent, under the admin-only label of the
 * books: only an admin or the owner who asked reads them. `act` names what
 * the person asked for in the refusal, such as "read the books", and
 * `outcome` says that nothing happened.
 */

export function readBooksAsAdmin<Value>(
  context: SessionToolContext,
  act: string,
  read: (scope: BooksScope) => Promise<Value>,
  outcome: "Nothing changed" | "Nothing was read" = "Nothing changed",
): Promise<Value> {
  return readMemberRecord(context, {
    source: "books_ledger",
    recordId: "books",
    mayRead: (member) => roleMayConfigure(member.role),
    refusal: () => new BooksRequestError(adminOnly(act, outcome)),
    read: () => read(scopeOf(context)),
  });
}

/**
 * The books before a card changes them: only an admin or the owner who
 * asked reads them, and the books must be set up. `change` names the change
 * in the refusal, such as "change a setting of the books".
 */
export async function settingsView(
  context: SessionToolContext,
  change = "change a setting of the books",
): Promise<Extract<BooksView, { state: "set_up" }>> {
  const view = await readBooksAsAdmin(context, change, async (scope) =>
    valueOf(await readBooksView(scope)),
  );
  if (view.state !== "set_up")
    throw new BooksRequestError(
      "The books are not set up. An admin sets them up on the Books page. Tell the person.",
    );
  return view;
}

export function yen(amount: number): string {
  return `¥${amount.toLocaleString("en")}`;
}
