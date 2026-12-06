import {
  MAX_ARTIFACT_BYTES,
  MAX_DOCUMENT_BYTES,
} from "@kiji-kinetics/production-simulation";
import { hasExactKeys } from "@kiji-kinetics/std";
import type { StrictUnion } from "@kiji-kinetics/type-utils";
import type { Env } from "@kiji-kinetics/kernel/env";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readBoundedJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import {
  prepareSavedRun,
  readPreparedRun,
  readPublishedArtifact,
  readStagedArtifact,
  stageRunArtifact,
} from "../../bakery/saved-run";
import { recheckRequest, savedRunRefusal } from "./bakery-run-replies";

export type BakeryRunArtifactRoute = Readonly<{
  kind: "bakeryRunArtifacts";
  organisationIdRaw: string;
  id: string;
}> &
  StrictUnion<
    | Readonly<{ action: "prepare" }>
    | Readonly<{ action: "staged" | "published"; digest: string }>
  >;

export function matchBakeryRunArtifactRoute(
  pathname: string,
): BakeryRunArtifactRoute | null {
  const prepared =
    /^\/v1\/control\/organisations\/([^/]+)\/bakery\/runs\/prepared\/([a-f0-9]{64})(?:\/artifacts\/([a-f0-9]{64}))?$/u.exec(
      pathname,
    );
  if (prepared?.[1] !== undefined && prepared[2] !== undefined) {
    const organisationIdRaw = decodeURIComponent(prepared[1]);
    if (prepared[3] === undefined)
      return {
        kind: "bakeryRunArtifacts",
        organisationIdRaw,
        id: prepared[2],
        action: "prepare",
      };
    return {
      kind: "bakeryRunArtifacts",
      organisationIdRaw,
      id: prepared[2],
      action: "staged",
      digest: prepared[3],
    };
  }
  const published =
    /^\/v1\/control\/organisations\/([^/]+)\/bakery\/runs\/([a-f0-9]{64})\/artifacts\/([a-f0-9]{64})$/u.exec(
      pathname,
    );
  if (
    published?.[1] === undefined ||
    published[2] === undefined ||
    published[3] === undefined
  )
    return null;
  return {
    kind: "bakeryRunArtifacts",
    organisationIdRaw: decodeURIComponent(published[1]),
    id: published[2],
    action: "published",
    digest: published[3],
  };
}

/**
 * A person prepares a run and stages its artifacts before a save publishes
 * it; anyone who can read the Organisation reads the artifacts of a
 * published run.
 */
export async function handleBakeryRunArtifactRoute(
  request: Request,
  env: Env,
  route: BakeryRunArtifactRoute,
): Promise<Response> {
  const mutation = request.method === "POST";
  if (
    (route.action === "published" && mutation) ||
    (request.method !== "GET" && !mutation)
  )
    return controlError("method_not_allowed", 405);
  const role = route.action === "published" ? "viewer" : "admin";
  const access = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    role,
    mutation,
  );
  if (!access.ok) return access.response;
  const person = {
    archive: env.ARCHIVE,
    organisationId: access.organisationId,
    userId: access.authenticated.session.userId,
    id: route.id,
    recheck: recheckRequest(
      request,
      env,
      route.organisationIdRaw,
      role,
      mutation,
    ),
  };
  try {
    switch (route.action) {
      case "prepare": {
        let prepared;
        if (mutation) {
          const body = await readBoundedJsonRecord(
            request,
            MAX_DOCUMENT_BYTES + 1024,
          );
          if (
            body === null ||
            !hasExactKeys(body, ["expectedId", "name", "document"]) ||
            body.expectedId !== route.id
          )
            return controlError("bakery_run_invalid", 422);
          prepared = await prepareSavedRun({
            ...person,
            name: body.name,
            document: body.document,
          });
        } else prepared = await readPreparedRun(person);
        if (!prepared.ok) return savedRunRefusal(prepared.error);
        return controlJson({
          ok: true,
          id: route.id,
          missing: prepared.value.missing,
        });
      }
      case "published": {
        const artifact = await readPublishedArtifact({
          ...person,
          digest: route.digest,
        });
        return artifact.ok
          ? controlJson(artifact.value)
          : savedRunRefusal(artifact.error);
      }
      case "staged": {
        if (!mutation) {
          const artifact = await readStagedArtifact({
            ...person,
            digest: route.digest,
          });
          return artifact.ok
            ? controlJson(artifact.value)
            : savedRunRefusal(artifact.error);
        }
        const body = await readBoundedJsonRecord(
          request,
          MAX_ARTIFACT_BYTES * 2 + 1024,
        );
        if (
          body === null ||
          !hasExactKeys(body, ["content"]) ||
          typeof body.content !== "string"
        )
          return controlError("bakery_run_artifact_invalid", 422);
        const staged = await stageRunArtifact({
          ...person,
          digest: route.digest,
          content: body.content,
        });
        return staged.ok
          ? controlJson({ ok: true, ...staged.value })
          : savedRunRefusal(staged.error);
      }
    }
  } catch {
    return controlError("bakery_runs_unavailable", 503);
  }
}
