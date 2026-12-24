import type { ControlRequest } from "@kiji-kinetics/control/worker/route-table";
import { notedChange } from "@kiji-kinetics/control/worker/request-change";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type { ControlRole } from "@kiji-kinetics/tenancy/data/control-plane";
import { personReaderKey, recordActivity } from "./activity";
import type { OperationSubject } from "./operation";

/**
 * The activity of the pages whose changes are no operation yet (FND-12). One
 * list declares each path below an Organisation, and the router writes one line
 * after a change. A change that becomes an operation leaves the list, because
 * the gate writes its line.
 *
 * - A role: the lowest role that may read the record, and so the line.
 * - `shop`: the commerce engine signs a receipt that names the person, and
 *   `activity_read` reads it there. A second line would say it two times.
 * - `none`: no change of a record of the Organisation: a message, a draft that
 *   is not saved, a question by POST, or a private record of one person.
 *
 * `:name` in a path is an id. The first one is the subject of the line. The name
 * of the change is the one that the handler or the admission noted, or the words
 * of the path. A path that ends with `/*` stands also for each longer path. The
 * first path of the list that matches counts.
 */
type PageChangeRule = ControlRole | "shop" | "none";

export type PageChanges = Readonly<Record<string, PageChangeRule>>;

type PageChangePath = Readonly<{
  pattern: RegExp;
  name: string;
  subjectType: string;
  rule: PageChangeRule;
}>;

const ORGANISATION_PATH = /^\/v1\/control\/organisations\/[^/]+(?:\/(.*))?$/u;
const DAY_MS = 24 * 60 * 60 * 1_000;
/** The longest id of a record that a line holds. */
const MAX_SUBJECT_ID = 200;

/**
 * The recorder that the router calls after each answer. A refused request and a
 * read write nothing. A change that nobody declared still gets a line, which
 * only an admin may read, so a new path is never a gap.
 */
export function pageChangeRecorder(
  changes: PageChanges,
): (call: ControlRequest, response: Response) => Promise<void> {
  const paths = Object.entries(changes).map(pageChangePath);
  return async ({ request, url }, response) => {
    if (!response.ok) return;
    const change = notedChange(request);
    if (change === null) return;
    const path = ORGANISATION_PATH.exec(url.pathname)?.[1];
    if (path === undefined) return;
    const declared = paths.find(({ pattern }) => pattern.test(path));
    const { rule, ...found } = declared ?? undeclared(path);
    if (rule === "shop" || rule === "none") return;
    const now = Date.now();
    const { authorized } = change;
    const { personId } = authorized.membership;
    const operation = change.name ?? found.name;
    const subject: OperationSubject = {
      type: found.subjectType,
      id: change.subjectId ?? pathId(found.pattern.exec(path)?.[1]),
    };
    try {
      await recordActivity(
        {
          scope: authorized.executionScope,
          // Only a request that the admission answers from its receipt is the
          // same change. A receipt lives one day, so the day is in the key.
          key: [
            "page",
            String(authorized.organisationId),
            String(personId),
            path,
            operation,
            ...(change.key === null
              ? [crypto.randomUUID()]
              : [change.key, String(Math.floor(now / DAY_MS))]),
          ],
          caller: "page",
          personId: String(personId),
          readerKey: personReaderKey(personId),
          what: {
            kind: "operation",
            operation,
            subject,
            readRole: rule,
          },
          turn: null,
        },
        // An accepted job still runs: a time must come first.
        response.status === 202 ? "staged" : "done",
        now,
      );
    } catch (error) {
      // The change happened. A line that is lost does not undo it.
      traceWarn("activity.page_change_not_recorded", {
        requestId: newRequestId(),
        organisationId: authorized.organisationId,
        operation,
        error: error instanceof Error ? error.message : "unknown",
      });
    }
  };
}

function pageChangePath([path, rule]: [
  string,
  PageChangeRule,
]): PageChangePath {
  const open = path.endsWith("/*");
  const parts = (open ? path.slice(0, -2) : path).split("/");
  const idName = parts.find((part) => part.startsWith(":"))?.slice(1);
  let captured = false;
  const pattern = parts
    .map((part) => {
      if (!part.startsWith(":")) return part;
      if (captured) return "[^/]+";
      captured = true;
      return "([^/]+)";
    })
    .join("/");
  // `commerce` in a path is the shop as a whole: it says nothing about the change.
  const words = parts
    .filter((part) => !part.startsWith(":"))
    .filter((part, index) => index > 0 || part !== "commerce")
    .map((part) => part.replaceAll("-", "_"));
  return {
    pattern: new RegExp(`^${pattern}${open ? "(?:/.*)?" : ""}$`, "u"),
    name: words.join(".") || "organisation",
    subjectType: idName ?? (words.join("_") || "organisation"),
    rule,
  };
}

/** The first word of a path is part of the program, so it holds no id. */
function undeclared(path: string): PageChangePath {
  const area = path.split("/", 1)[0] ?? "";
  return pageChangePath([`${area}/*`, "admin"]);
}

function pathId(raw: string | undefined): string | null {
  if (raw === undefined) return null;
  try {
    const id = decodeURIComponent(raw);
    return id.length > 0 && id.length <= MAX_SUBJECT_ID ? id : null;
  } catch {
    return null;
  }
}
