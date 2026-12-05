import type { Env } from "@kiji-kinetics/kernel/env";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlHeaders,
  controlJson,
  readBoundedJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import {
  MAX_RUN_SNAPSHOT_BYTES,
  isRunSnapshotCursor,
  isRunSnapshotId,
} from "@kiji-kinetics/kitchen-control-api/saved-runs";
import { hasExactKeys } from "@kiji-kinetics/std";
import {
  listSavedRuns,
  readSavedRun,
  saveRun,
  type SaveRunOrigin,
} from "../../bakery/saved-run";
import { recheckRequest, savedRunRefusal } from "./bakery-run-replies";

export type BakeryRunRoute = Readonly<{
  kind: "bakeryRuns";
  organisationIdRaw: string;
  id: string | null;
}>;

const MAX_RUN_SAVE_REQUEST_BYTES = MAX_RUN_SNAPSHOT_BYTES + 256;

export function matchBakeryRunRoute(pathname: string): BakeryRunRoute | null {
  const match =
    /^\/v1\/control\/organisations\/([^/]+)\/bakery\/runs(?:\/([a-f0-9]{64}))?$/u.exec(
      pathname,
    );
  if (match?.[1] === undefined) return null;
  return {
    kind: "bakeryRuns",
    organisationIdRaw: decodeURIComponent(match[1]),
    id: match[2] ?? null,
  };
}

/** The saved runs of an Organisation: save one, read one, list a page. */
export async function handleBakeryRunRoute(
  request: Request,
  env: Env,
  route: BakeryRunRoute,
): Promise<Response> {
  const saving = request.method === "POST" && route.id === null;
  if (!saving && request.method !== "GET")
    return controlError("method_not_allowed", 405);
  const role = saving ? "admin" : "viewer";
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    role,
    saving,
  );
  if (!authorized.ok) return authorized.response;
  const person = {
    archive: env.ARCHIVE,
    organisationId: authorized.organisationId,
    recheck: recheckRequest(
      request,
      env,
      route.organisationIdRaw,
      role,
      saving,
    ),
  };
  try {
    if (saving) {
      const body = await readBoundedJsonRecord(
        request,
        MAX_RUN_SAVE_REQUEST_BYTES,
      );
      const origin = parseRunSaveOrigin(body);
      if (body === null || origin === null || !isRunSnapshotId(body.expectedId))
        return controlError("bakery_run_invalid", 422);
      const saved = await saveRun({
        ...person,
        db: authorized.executionScope.database,
        userId: authorized.authenticated.session.userId,
        expectedId: body.expectedId,
        name: body.name,
        document: body.document,
        origin,
      });
      if (!saved.ok) return savedRunRefusal(saved.error);
      return controlJson(
        { ok: true, snapshot: saved.value.snapshot },
        saved.value.created ? 201 : 200,
      );
    }
    if (route.id !== null) {
      const stored = await readSavedRun({ ...person, id: route.id });
      if (!stored.ok) return savedRunRefusal(stored.error);
      const headers = controlHeaders();
      headers.set("content-type", "application/json; charset=utf-8");
      headers.set("x-content-type-options", "nosniff");
      return new Response(stored.value, { headers });
    }
    const cursor = new URL(request.url).searchParams.get("cursor");
    if (!isRunSnapshotCursor(cursor))
      return controlError("bakery_run_cursor_invalid", 422);
    const page = await listSavedRuns({ ...person, cursor });
    if (!page.ok) return savedRunRefusal(page.error);
    return controlJson({ ok: true, ...page.value });
  } catch {
    return controlError("bakery_runs_unavailable", 503);
  }
}

function parseRunSaveOrigin(
  body: Readonly<Record<string, unknown>> | null,
): SaveRunOrigin | null {
  if (body === null) return null;
  if (hasExactKeys(body, ["expectedId", "name", "document"]))
    return { kind: "manual" };
  if (
    hasExactKeys(body, ["expectedId", "name", "document", "agentEffectId"]) &&
    typeof body.agentEffectId === "string" &&
    /^surface_effect_[0-9a-f]{40}$/u.test(body.agentEffectId)
  )
    return { kind: "agent_effect", effectId: body.agentEffectId };
  return null;
}
