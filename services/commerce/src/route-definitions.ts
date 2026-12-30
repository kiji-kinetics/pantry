import type { Variant } from "@kiji-kinetics/type-utils";

export type RouteMethod = "DELETE" | "GET" | "POST" | "PUT";

type AnyRoute = Readonly<{ kind: string }>;

export type RouteDefinition<Route extends AnyRoute = AnyRoute> = Readonly<{
  method: RouteMethod;
  kind: Route["kind"];
  pattern: RegExp;
  route: (segments: readonly string[]) => Route | undefined;
  command?: `commerce.${string}.v${number}`;
}>;

type PathParameterNames<Path extends string> =
  Path extends `${string}:${infer Name}/${infer Rest}`
    ? Name | PathParameterNames<Rest>
    : Path extends `${string}:${infer Name}`
      ? Name
      : never;

type SameShape<A, B> = [A] extends [B]
  ? [B] extends [A]
    ? true
    : false
  : false;

type CheckedPath<
  Route extends AnyRoute,
  Kind extends Route["kind"],
  Path extends string,
> =
  SameShape<
    Variant<Route, Kind>,
    Readonly<{ kind: Kind } & Record<PathParameterNames<Path>, string>>
  > extends true
    ? Path
    : never;

export function routeFor<Route extends AnyRoute>() {
  return function route<
    const Kind extends Route["kind"],
    const Path extends string,
  >(
    method: RouteMethod,
    path: Path & CheckedPath<Route, Kind, Path>,
    kind: Kind,
    command?: RouteDefinition["command"],
  ): RouteDefinition<Route> {
    const names = path
      .split("/")
      .filter((segment) => segment.startsWith(":"))
      .map((segment) => segment.slice(1));
    return {
      method,
      kind,
      ...(command === undefined ? {} : { command }),
      pattern: pathPattern(path),
      route: (segments) => {
        const fields = Object.fromEntries(
          names.map((name, index) => [
            name,
            decodePathSegment(segments[index]),
          ]),
        );
        return { ...fields, kind } as Variant<Route, Kind>;
      },
    };
  };
}

export function pathPattern(path: string): RegExp {
  const source = path
    .split("/")
    .map((segment) => (segment.startsWith(":") ? "([^/]+)" : segment))
    .join("\\/");
  return new RegExp(`^${source}$`, "u");
}

export function decodePathSegment(value: string | undefined): string {
  if (value === undefined) throw new Error("Route path segment is missing");
  return decodeURIComponent(value);
}
