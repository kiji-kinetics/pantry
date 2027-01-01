import type { ControlRequest } from "@kiji-kinetics/control/worker/route-table";
import { notedChange } from "@kiji-kinetics/control/worker/request-change";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type { ControlRole } from "@kiji-kinetics/tenancy/data/control-plane";
import { personReaderKey, recordActivity } from "./activity";
import type { OperationSubject } from "./operation";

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
const MAX_SUBJECT_ID = 200;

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
          screenName: authorized.sharedScreen?.name ?? null,
          readerKey: personReaderKey(personId),
          what: {
            kind: "operation",
            operation,
            subject,
            readRole: rule,
          },
          turn: null,
        },
        response.status === 202 ? "staged" : "done",
        now,
      );
    } catch (error) {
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
