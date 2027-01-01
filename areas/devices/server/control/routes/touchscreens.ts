import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import type { Env } from "@kiji-kinetics/kernel/env";
import { parseOrganisationId } from "@kiji-kinetics/kernel/ids";
import { sha256Hex } from "@kiji-kinetics/std";
import { panelCommand } from "../../actors/touchscreens";

export async function handlePanelFeed(request: Request, env: Env) {
  if (request.method !== "GET" && request.method !== "POST")
    return controlError("method_not_allowed", 405);
  const token =
    /^Bearer pnl1\.([A-Za-z0-9:_-]{1,128})\.(panel_[a-f0-9]{24})\.([A-Za-z0-9_-]{43})$/u.exec(
      request.headers.get("Authorization") ?? "",
    );
  const organisation = parseOrganisationId(token?.[1] ?? "");
  if (!organisation.ok || !token?.[2] || !token[3])
    return controlError("panel_refused", 401);
  const id = token[2];
  const hash = await sha256Hex(token[3]);
  if (request.method === "POST") {
    const body = await readJsonRecord(request);
    if (
      !body.ok ||
      typeof body.value.revision !== "number" ||
      !Number.isSafeInteger(body.value.revision)
    )
      return controlError("panel_invalid", 422);
    const reply = await panelCommand(env, organisation.value, {
      kind: "ack",
      id,
      hash,
      revision: body.value.revision,
    });
    if (reply.kind === "saved") return controlJson({ ok: true });
    if (reply.kind === "refused" && reply.code === "panel_changed")
      return controlError("panel_changed", 409);
    return controlError("panel_refused", 401);
  }
  const firmware = request.headers.get("X-Panel-Firmware")?.trim() || null;
  if (firmware !== null && !/^[ -~]{1,64}$/u.test(firmware))
    return controlError("panel_invalid", 422);
  const localToken =
    request.headers.get("X-Panel-LAN") === "1"
      ? await sha256Hex("pantry-panel-lan-v1:" + token[3])
      : null;
  const reply = await panelCommand(env, organisation.value, {
    kind: "feed",
    localHash: localToken === null ? null : await sha256Hex(localToken),
    firmware,
    id,
    hash,
  });
  if (reply.kind === "feed") {
    if (localToken && reply.local)
      return controlJson({
        ...reply.feed,
        local: { ...reply.local, token: localToken },
      });
    return controlJson(reply.feed);
  }
  if (reply.kind === "refused" && reply.code === "panel_changed")
    return controlError("panel_changed", 409);
  return controlError("panel_refused", 401);
}
