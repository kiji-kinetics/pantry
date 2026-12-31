import {
  authorizeOrganisationRequest,
  memberCapabilityIds,
  memberReader,
} from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readBoundedJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import type { Env } from "@kiji-kinetics/kernel/env";
import { assertNever } from "@kiji-kinetics/std";
import { runRead } from "./read";
import type { ReadRegistry } from "./read-registry";

type ReadRoute = Readonly<{
  kind: "read";
  organisationIdRaw: string;
  readId: string;
}>;

export function matchReadRoute(pathname: string): ReadRoute | null {
  const matched =
    /^\/v1\/control\/organisations\/([^/]+)\/reads\/([a-z_]+\.read)$/u.exec(
      pathname,
    );
  if (matched === null) return null;
  try {
    return {
      kind: "read",
      organisationIdRaw: decodeURIComponent(matched[1] ?? ""),
      readId: matched[2] ?? "",
    };
  } catch {
    return null;
  }
}

const MAX_INPUT_BYTES = 8_192;

export async function handleReadRoute(
  registry: ReadRegistry<Env>,
  request: Request,
  env: Env,
  route: ReadRoute,
): Promise<Response> {
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    "viewer",
    true,
    "disclose",
  );
  if (!authorized.ok) return authorized.response;
  const read = registry.find(route.readId);
  if (read === null) return controlError("not_found", 404);
  const input = await readBoundedJsonRecord(request, MAX_INPUT_BYTES);
  const reader = memberReader(authorized);
  const answer = await runRead(read, input, {
    context: {
      env,
      scope: authorized.executionScope,
      member: authorized.membership,
      accountAuthority: reader.accountAuthority,
      now: Date.now(),
      agentCapabilities: () => memberCapabilityIds(reader),
    },
    flow: null,
  });
  switch (answer.kind) {
    case "found":
      return controlJson({ ok: true, view: answer.view });
    case "invalid":
      return controlError("read_input_invalid", 422);
    case "forbidden":
      return controlError("organisation_role_insufficient", 403);
    case "closed":
      return controlError("read_permission_missing", 403);
    case "missing":
      return controlError("not_found", 404);
    case "unavailable":
      return controlError("read_unavailable", 503);
    default:
      return assertNever(answer);
  }
}
