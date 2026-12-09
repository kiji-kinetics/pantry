import type { BuyerRoute, CommerceRoute } from "../../http-routes.ts";
import { errorMessage, isRecord } from "@kiji-kinetics/std";
import type { HttpRouteContext } from "../context.ts";
import { hasMerchantId, readJsonBody } from "../request-body.ts";
import { jsonResponse } from "../responses.ts";
import type { Variant } from "@kiji-kinetics/type-utils";

export async function listPluginsRoute(
  ctx: HttpRouteContext,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "list_plugins">,
): Promise<Response> {
  return jsonResponse(200, ctx.authority.listPlugins(route.merchantId));
}

export async function previewPluginChangeRoute(
  ctx: HttpRouteContext,
  request: Request,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "preview_plugin_change">,
): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  let preview;
  try {
    preview = ctx.authority.previewPluginChange(
      route.merchantId,
      route.pluginId,
      body.value,
    );
  } catch (error) {
    return jsonResponse(400, { message: errorMessage(error) });
  }
  return preview === undefined
    ? jsonResponse(404, { message: "Plugin not found" })
    : jsonResponse(200, preview);
}

export async function pluginStateRoute(
  ctx: HttpRouteContext,
  request: Request,
  route: Variant<
    Exclude<CommerceRoute, BuyerRoute>,
    "pause_plugin" | "resume_plugin"
  >,
): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const schemaVersion =
    route.kind === "pause_plugin"
      ? "commerce.pause-plugin.v1"
      : "commerce.resume-plugin.v1";
  if (
    !hasMerchantId(body.value, route.merchantId) ||
    !isRecord(body.value) ||
    body.value.pluginId !== route.pluginId ||
    body.value.schemaVersion !== schemaVersion
  )
    return jsonResponse(400, {
      message: "The path and the command must name the same change",
    });
  return jsonResponse(200, ctx.authority.changePlugin(body.value));
}

export async function configurePluginRoute(
  ctx: HttpRouteContext,
  request: Request,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "configure_plugin">,
): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  if (
    !hasMerchantId(body.value, route.merchantId) ||
    !isRecord(body.value) ||
    body.value.pluginId !== route.pluginId
  )
    return jsonResponse(400, {
      message: "The path and the command must name the same plugin",
    });
  return jsonResponse(200, ctx.authority.configurePlugin(body.value));
}
