import type { Env } from "@kiji-kinetics/kernel/env";
import { needsMe, type NeedsMePart } from "@kiji-kinetics/operations/needs-me";
import { listWaitingDrafts } from "../receipts";
import { booksScopeOf } from "./scope";

export const booksNeedsMe: readonly NeedsMePart<Env>[] = [
  {
    id: "books_draft",
    role: "admin",
    readers: "page_roles",
    run: async (context) => {
      const drafts = await listWaitingDrafts(booksScopeOf(context));
      if (!drafts.ok)
        return drafts.error.code === "books_not_set_up"
          ? needsMe("books", true, [])
          : { kind: "unavailable" };
      return needsMe(
        "books",
        true,
        drafts.value.map(({ draftId, bookDate, source, createdAt }) => ({
          id: draftId,
          what: `Check the ${source.kind.replaceAll("_", " ")} entry of ${bookDate}`,
          since: Date.parse(createdAt),
        })),
      );
    },
  },
];
