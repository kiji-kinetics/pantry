import {
  initialLayoutId,
  isLayoutId,
} from "@kiji-kinetics/control-api/portal/touchscreen";
import { panelCommand } from "../../actors/touchscreens";
import type {
  DeviceGatewayStart,
  DeviceList,
  DeviceSnapshotList,
} from "@kiji-kinetics/control-api";

import {
  roleMayConfigure,
  roleMayOperate,
} from "@kiji-kinetics/tenancy/data/control-plane";
import { readDeviceActivity } from "../../activity";
import { readDeviceHistory } from "../../history";
import { memberMayUseSnapshots } from "../../snapshot-access";
import {
  listStoredSnapshots,
  readStoredSnapshot,
  snapshotsAreEnabled,
} from "../../snapshots";
import { readDeviceAlertSetting, startGatewayEnrollment } from "../../store";
import { readDeviceList } from "../../device-list";
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { requirePublicOrigin } from "@kiji-kinetics/kernel/public-origin";
import {
  authorizeOrganisationRequest,
  type AuthorizedOrganisationRequest,
} from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";

export type DeviceControlRoute = Readonly<{
  kind: "devices";
  organisationIdRaw: string;
  target:
    | Readonly<{ kind: "panels" }>
    | Readonly<{ kind: "list" }>
    | Readonly<{ kind: "alert_settings" }>
    | Readonly<{ kind: "gateways" }>
    | Readonly<{ kind: "history" }>
    | Readonly<{ kind: "snapshot_image"; snapshotId: string }>
    | Readonly<{ kind: "snapshot_list"; subjectId: string }>
    | Readonly<{ kind: "activity"; subjectId: string }>;
}>;

const SUBJECT_ID = "(?:dgw|dev)_[a-f0-9]{24}";
const NAME_LIMIT = 120;
const LOCATION_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,63}$/u;

export function matchDeviceControlRoute(
  pathname: string,
): DeviceControlRoute | null {
  const match = new RegExp(
    `^/v1/control/organisations/([^/]+)/devices(?:/(alert-settings|gateways|history|panels)|/snapshots/(dsn_[a-f0-9]{24})|/(${SUBJECT_ID})/(activity|snapshots))?$`,
    "u",
  ).exec(pathname);
  if (match === null) return null;
  const organisationIdRaw = decodeURIComponent(match[1] ?? "");
  const named = match[2];
  const snapshotId = match[3];
  const subjectId = match[4];
  const verb = match[5];
  if (snapshotId !== undefined)
    return {
      kind: "devices",
      organisationIdRaw,
      target: { kind: "snapshot_image", snapshotId },
    };
  if (named === "panels")
    return { kind: "devices", organisationIdRaw, target: { kind: "panels" } };
  if (named === "alert-settings")
    return {
      kind: "devices",
      organisationIdRaw,
      target: { kind: "alert_settings" },
    };
  if (named === "gateways")
    return { kind: "devices", organisationIdRaw, target: { kind: "gateways" } };
  if (named === "history")
    return { kind: "devices", organisationIdRaw, target: { kind: "history" } };
  if (subjectId !== undefined && verb !== undefined)
    return {
      kind: "devices",
      organisationIdRaw,
      target:
        verb === "activity"
          ? { kind: "activity", subjectId }
          : { kind: "snapshot_list", subjectId },
    };
  return { kind: "devices", organisationIdRaw, target: { kind: "list" } };
}

export async function handleDeviceControlRoute(
  request: Request,
  env: Env,
  route: DeviceControlRoute,
): Promise<Response> {
  const { target, organisationIdRaw } = route;
  const authorize = (
    role: "viewer" | "operator" | "admin",
    mutation: boolean,
  ) =>
    authorizeOrganisationRequest(
      request,
      env,
      organisationIdRaw,
      role,
      mutation,
    );
  switch (target.kind) {
    case "panels": {
      if (request.method !== "GET")
        return controlError("method_not_allowed", 405);
      const auth = await authorize("operator", false);
      if (!auth.ok) return auth.response;
      const params = new URL(request.url).searchParams;
      const layoutId = params.get("layout") ?? initialLayoutId;
      if (!isLayoutId(layoutId)) return controlError("panel_invalid", 422);
      if (params.has("version")) {
        const draft = Number(params.get("version"));
        if (!Number.isSafeInteger(draft) || draft < 1)
          return controlError("panel_invalid", 422);
        const version = await panelCommand(env, auth.organisationId, {
          kind: "version",
          layoutId,
          draft,
        });
        return version.kind === "version"
          ? controlJson(version.widgets)
          : controlError("panel_missing", 404);
      }
      const result = await panelCommand(env, auth.organisationId, {
        kind: "workspace",
        layoutId,
      });
      if (result.kind === "refused") return controlError(result.code, 404);
      return result.kind === "workspace"
        ? controlJson(result.workspace)
        : controlError("panel_unavailable", 503);
    }
    case "list": {
      if (request.method !== "GET")
        return controlError("method_not_allowed", 405);
      const authorized = await authorize("viewer", false);
      return authorized.ok ? readList(env, authorized) : authorized.response;
    }
    case "alert_settings": {
      if (request.method !== "GET")
        return controlError("method_not_allowed", 405);
      const authorized = await authorize("viewer", false);
      if (!authorized.ok) return authorized.response;
      return controlJson({
        ok: true,
        setting: await readDeviceAlertSetting(
          authorized.executionScope.database,
          authorized.organisationId,
        ),
      });
    }
    case "gateways": {
      if (request.method !== "POST")
        return controlError("method_not_allowed", 405);
      const authorized = await authorize("admin", true);
      return authorized.ok
        ? startGateway(request, env, authorized)
        : authorized.response;
    }
    case "snapshot_list": {
      if (request.method !== "GET")
        return controlError("method_not_allowed", 405);
      const authorized = await authorize("operator", false);
      return authorized.ok
        ? listSnapshots(authorized, target.subjectId)
        : authorized.response;
    }
    case "snapshot_image": {
      if (request.method !== "GET")
        return controlError("method_not_allowed", 405);
      const authorized = await authorize("operator", false);
      return authorized.ok
        ? readSnapshotImage(env, authorized, target.snapshotId)
        : authorized.response;
    }
    case "history": {
      if (request.method !== "GET")
        return controlError("method_not_allowed", 405);
      const authorized = await authorize("operator", false);
      return authorized.ok
        ? controlJson(
            await readDeviceHistory(env, authorized.executionScope, {
              now: Date.now(),
            }),
          )
        : authorized.response;
    }
    case "activity": {
      if (request.method !== "GET")
        return controlError("method_not_allowed", 405);
      const authorized = await authorize("operator", false);
      if (!authorized.ok) return authorized.response;
      const activity = await readDeviceActivity(
        env,
        authorized.executionScope,
        target.subjectId,
      );
      return activity === null
        ? controlError("device_not_found", 404)
        : controlJson(activity);
    }
  }
}

function snapshotAccessRefused(): Response {
  return controlError("device_camera_access_needed", 403);
}

async function listSnapshots(
  authorized: AuthorizedOrganisationRequest,
  deviceId: string,
): Promise<Response> {
  const db = authorized.executionScope.database;
  if (!(await memberMayUseSnapshots(authorized)))
    return snapshotAccessRefused();
  const snapshots = await listStoredSnapshots(
    db,
    authorized.organisationId,
    deviceId,
    Date.now(),
  );
  return controlJson({
    ok: true,
    snapshots: snapshots.map((snapshot) => ({
      snapshotId: snapshot.snapshotId,
      reason: snapshot.reason,
      takenAt: snapshot.storedAt ?? snapshot.createdAt,
      expiresAt: snapshot.expiresAt,
    })),
  } satisfies DeviceSnapshotList);
}

async function readSnapshotImage(
  env: Env,
  authorized: AuthorizedOrganisationRequest,
  snapshotId: string,
): Promise<Response> {
  const db = authorized.executionScope.database;
  if (!(await memberMayUseSnapshots(authorized)))
    return snapshotAccessRefused();
  const snapshot = await readStoredSnapshot(
    db,
    authorized.organisationId,
    snapshotId,
    Date.now(),
  );
  if (snapshot === null) return controlError("device_snapshot_not_found", 404);
  const object = await env.ARCHIVE.get(snapshot.objectKey);
  if (object === null) return controlError("device_snapshot_not_found", 404);
  return new Response(object.body, {
    headers: {
      "content-type": "image/jpeg",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

function cleanName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.trim();
  return name.length === 0 || name.length > NAME_LIMIT ? null : name;
}

async function startGateway(
  request: Request,
  env: Env,
  authorized: AuthorizedOrganisationRequest,
): Promise<Response> {
  const body = await readJsonRecord(request);
  const fields = body.ok ? body.value : {};
  const name = cleanName(fields.name);
  const locationId =
    typeof fields.locationId === "string" ? fields.locationId.trim() : "";
  if (name === null || !LOCATION_PATTERN.test(locationId))
    return controlError("device_gateway_invalid", 422);
  const started = await startGatewayEnrollment(
    authorized.executionScope.database,
    {
      organisationId: authorized.organisationId,
      locationId,
      name,
      userId: authorized.authenticated.session.userId,
      now: Date.now(),
    },
  );
  const origin = requirePublicOrigin(env.PANTRY_PUBLIC_ORIGIN);
  return controlJson(
    {
      ok: true,
      gatewayId: started.gatewayId,
      code: started.code,
      expiresAt: started.expiresAt,
      installCommand: `curl -fsSL ${origin}/shop-gateway/install.sh | sh -s -- --url ${origin} --organisation ${authorized.organisationId} --gateway ${started.gatewayId} --code ${started.code}`,
    } satisfies DeviceGatewayStart,
    201,
  );
}

async function readList(
  env: Env,
  authorized: AuthorizedOrganisationRequest,
): Promise<Response> {
  const { devices, unavailableKinds } = await readDeviceList(
    env,
    authorized.executionScope,
    {
      mayReadFaultText: roleMayOperate(authorized.membership.role),
      mayReadNetwork: roleMayConfigure(authorized.membership.role),
      now: Date.now(),
    },
  );
  if (unavailableKinds.length > 0)
    traceWarn("control.device_read_failed", {
      requestId: newRequestId(),
      organisationId: authorized.organisationId,
      kinds: unavailableKinds,
    });
  const locations = new Set<string>();
  for (const device of devices) {
    if (device.kind === "gateway") locations.add(device.locationId);
    if (device.kind === "payment_terminal") locations.add(device.name);
  }
  return controlJson({
    ok: true,
    devices: [...devices],
    unavailableKinds: [...unavailableKinds],
    locations: [...locations],
    snapshotsEnabled: await snapshotsAreEnabled(
      authorized.executionScope.database,
      authorized.organisationId,
    ).catch(() => false),
  } satisfies DeviceList);
}
