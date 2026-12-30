import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import type { Result } from "@kiji-kinetics/kernel/result";
import { roleMayConfigure } from "@kiji-kinetics/tenancy/data/control-plane";
import { readMemberRecord } from "@kiji-kinetics/tool-handlers/agent-tools/member-record-read";

import { booksChanged } from "../../actors/books-collaboration-rooms";
import type { BooksFailure, BooksScope } from "../../ledger-scope";
import { BooksRequestError } from "./services";

export function scopeOf(context: SessionToolContext): BooksScope {
  const scope = context.execution.scope;
  return {
    env: context.env,
    db: scope.database,
    organisationId: scope.organisationId,
    changed: (month) => booksChanged(context.env, scope, month),
  };
}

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

export function adminOnly(
  act: string,
  outcome: "Nothing changed" | "Nothing was read",
): string {
  return `Only an admin or the owner can ${act}, and the person who asked cannot. ${outcome}. Tell the person; do not ask for a permission or retry.`;
}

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

export function yen(amount: number): string {
  return `¥${amount.toLocaleString("en")}`;
}
