// The routes of the ledger engine (Plan 110). The engine parses a request
// with this table, the client builds its paths from it, and
// `pnpm lint:ledger-spec` checks that services/ledger/docs/spec.md names
// each route. Every path starts with `/v1/books/<booksId>`.

/**
 * Who may call a route: the operator token only, or an app installation
 * token of the same books with the scope.
 */
export type LedgerRouteAccess = "operator" | "books:read" | "books:write";

export const LEDGER_API_SCOPES = ["books:read", "books:write"] as const;

type RouteDefinition = Readonly<{
  method: "GET" | "POST" | "PATCH" | "DELETE";
  /** The path after `/v1/books/<booksId>`; `:name` is one segment. */
  path: string;
  access: LedgerRouteAccess;
}>;

export const LEDGER_ROUTES = {
  provision_books: { method: "POST", path: "", access: "operator" },
  erase_books: { method: "DELETE", path: "", access: "operator" },
  read_books: { method: "GET", path: "", access: "books:read" },
  set_up_books: { method: "POST", path: "/setup", access: "books:write" },
  add_account: { method: "POST", path: "/accounts", access: "books:write" },
  rename_account: {
    method: "PATCH",
    path: "/accounts/:accountCode",
    access: "books:write",
  },
  add_sub_account: {
    method: "POST",
    path: "/sub-accounts",
    access: "books:write",
  },
  post_entry: { method: "POST", path: "/entries", access: "books:write" },
  list_entries: { method: "GET", path: "/entries", access: "books:read" },
  read_entry: {
    method: "GET",
    path: "/entries/:entryId",
    access: "books:read",
  },
  reverse_entry: {
    method: "POST",
    path: "/entries/:entryId/reverse",
    access: "books:write",
  },
  correct_entry: {
    method: "POST",
    path: "/entries/:entryId/correct",
    access: "books:write",
  },
  link_document: {
    method: "POST",
    path: "/entries/:entryId/documents",
    access: "books:write",
  },
  add_document: { method: "POST", path: "/documents", access: "books:write" },
  list_documents: { method: "GET", path: "/documents", access: "books:read" },
  read_document: {
    method: "GET",
    path: "/documents/:documentId",
    access: "books:read",
  },
  read_document_file: {
    method: "GET",
    path: "/documents/:documentId/file",
    access: "books:read",
  },
  link_clearing: { method: "POST", path: "/clearings", access: "books:write" },
  list_open_items: {
    method: "GET",
    path: "/open-items",
    access: "books:read",
  },
  add_fixed_entry: {
    method: "POST",
    path: "/fixed-entries",
    access: "books:write",
  },
  list_fixed_entries: {
    method: "GET",
    path: "/fixed-entries",
    access: "books:read",
  },
  end_fixed_entry: {
    method: "POST",
    path: "/fixed-entries/:fixedEntryId/end",
    access: "books:write",
  },
  post_fixed_entries: {
    method: "POST",
    path: "/periods/:month/fixed-entries",
    access: "books:write",
  },
  set_statement_account: {
    method: "POST",
    path: "/statement-accounts",
    access: "books:write",
  },
  list_statement_accounts: {
    method: "GET",
    path: "/statement-accounts",
    access: "books:read",
  },
  add_statement_lines: {
    method: "POST",
    path: "/statement-lines",
    access: "books:write",
  },
  list_statement_lines: {
    method: "GET",
    path: "/statement-lines",
    access: "books:read",
  },
  link_statement_match: {
    method: "POST",
    path: "/statement-matches",
    access: "books:write",
  },
  create_draft: { method: "POST", path: "/drafts", access: "books:write" },
  list_drafts: { method: "GET", path: "/drafts", access: "books:read" },
  read_draft: {
    method: "GET",
    path: "/drafts/:draftId",
    access: "books:read",
  },
  confirm_draft: {
    method: "POST",
    path: "/drafts/:draftId/confirm",
    access: "books:write",
  },
  revise_draft: {
    method: "POST",
    path: "/drafts/:draftId/revise",
    access: "books:write",
  },
  dismiss_draft: {
    method: "POST",
    path: "/drafts/:draftId/dismiss",
    access: "books:write",
  },
  list_periods: { method: "GET", path: "/periods", access: "books:read" },
  export_books: { method: "GET", path: "/export", access: "books:read" },
  read_month_pack: {
    method: "GET",
    path: "/periods/:month/pack",
    access: "books:read",
  },
  close_period: {
    method: "POST",
    path: "/periods/:month/close",
    access: "books:write",
  },
  read_period: {
    method: "GET",
    path: "/periods/:month",
    access: "books:read",
  },
  begin_close: {
    method: "POST",
    path: "/periods/:month/close/begin",
    access: "books:write",
  },
  finish_close: {
    method: "POST",
    path: "/periods/:month/close/finish",
    access: "books:write",
  },
  stop_close: {
    method: "POST",
    path: "/periods/:month/close/stop",
    access: "books:write",
  },
  empty_temporary_accounts: {
    method: "POST",
    path: "/periods/:month/close/temporary-accounts",
    access: "books:write",
  },
  add_fixed_asset: {
    method: "POST",
    path: "/fixed-assets",
    access: "books:write",
  },
  list_fixed_assets: {
    method: "GET",
    path: "/fixed-assets",
    access: "books:read",
  },
  retire_fixed_asset: {
    method: "POST",
    path: "/fixed-assets/:assetId/retire",
    access: "books:write",
  },
  list_years: { method: "GET", path: "/years", access: "books:read" },
  read_year: { method: "GET", path: "/years/:year", access: "books:read" },
  read_depreciation: {
    method: "GET",
    path: "/years/:year/depreciation",
    access: "books:read",
  },
  post_depreciation: {
    method: "POST",
    path: "/years/:year/depreciation",
    access: "books:write",
  },
  read_statements: {
    method: "GET",
    path: "/years/:year/statements",
    access: "books:read",
  },
  close_year: {
    method: "POST",
    path: "/years/:year/close",
    access: "books:write",
  },
  read_trial_balance: {
    method: "GET",
    path: "/trial-balance/:month",
    access: "books:read",
  },
  read_account_ledger: {
    method: "GET",
    path: "/accounts/:accountCode/ledger/:month",
    access: "books:read",
  },
} as const satisfies Record<string, RouteDefinition>;

export type LedgerRouteKind = keyof typeof LEDGER_ROUTES;

export type LedgerRoute = Readonly<{
  kind: LedgerRouteKind;
  booksId: string;
  params: Readonly<Record<string, string>>;
}>;

const BOOKS_PREFIX = /^\/v1\/books\/([a-z0-9][a-z0-9_.-]{0,63})(\/.*)?$/u;

/** The route of a method and a path, or undefined. */
export function parseLedgerRoute(
  method: string,
  pathname: string,
): LedgerRoute | undefined {
  const match = BOOKS_PREFIX.exec(pathname);
  if (match === null) return undefined;
  const booksId = match[1]!;
  const rest = (match[2] ?? "").split("/").filter((part) => part !== "");
  for (const [kind, route] of Object.entries(LEDGER_ROUTES) as [
    LedgerRouteKind,
    RouteDefinition,
  ][]) {
    if (route.method !== method) continue;
    const pattern = route.path.split("/").filter((part) => part !== "");
    if (pattern.length !== rest.length) continue;
    const params: Record<string, string> = {};
    const matches = pattern.every((part, index) => {
      const segment = rest[index]!;
      if (part.startsWith(":")) {
        const value = decodedSegment(segment);
        if (value === null) return false;
        params[part.slice(1)] = value;
        return true;
      }
      return part === segment;
    });
    if (matches) return { kind, booksId, params };
  }
  return undefined;
}

/** A decoded path segment, or null for one that does not decode ("%E0"). */
function decodedSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

/** The path of a route with its parameters. */
export function ledgerRoutePath(
  kind: LedgerRouteKind,
  booksId: string,
  params: Readonly<Record<string, string>> = {},
): string {
  const path = LEDGER_ROUTES[kind].path.replace(
    /:([A-Za-z]+)/gu,
    (_whole, name: string) => {
      const value = params[name];
      if (value === undefined) throw new Error(`The path needs ${name}`);
      return encodeURIComponent(value);
    },
  );
  return `/v1/books/${encodeURIComponent(booksId)}${path}`;
}
