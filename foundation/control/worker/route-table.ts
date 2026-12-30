import type { Env } from "@kiji-kinetics/kernel/env";
import { controlError } from "./http";

export type ControlRequest = Readonly<{
  request: Request;
  env: Env;
  url: URL;
  execution: ExecutionContext | null;
}>;

type ControlHandler = (call: ControlRequest) => Response | Promise<Response>;

export type ControlRouteFamily = (pathname: string) => ControlHandler | null;

export function controlRouteFamilyWith<Route>(
  match: (pathname: string) => Route | null,
  handle: (call: ControlRequest, route: Route) => Response | Promise<Response>,
): ControlRouteFamily {
  return (pathname) => {
    const route = match(pathname);
    return route === null ? null : (call) => handle(call, route);
  };
}

export function controlRouteFamily<Route>(
  match: (pathname: string) => Route | null,
  handle: (
    request: Request,
    env: Env,
    route: Route,
  ) => Response | Promise<Response>,
): ControlRouteFamily {
  return controlRouteFamilyWith(match, (call, route) =>
    handle(call.request, call.env, route),
  );
}

type ControlAnswered = (
  call: ControlRequest,
  response: Response,
) => Promise<void>;

export async function handleControlRouteTable(
  families: readonly ControlRouteFamily[],
  request: Request,
  env: Env,
  execution: ExecutionContext | null,
  answered: ControlAnswered,
): Promise<Response> {
  const url = new URL(request.url);
  for (const family of families) {
    const handler = family(url.pathname);
    if (handler === null) continue;
    const call = { request, env, url, execution };
    const response = await handler(call);
    const recorded = answered(call, response);
    if (execution === null) await recorded;
    else execution.waitUntil(recorded);
    return response;
  }
  return controlError("not_found", 404);
}
