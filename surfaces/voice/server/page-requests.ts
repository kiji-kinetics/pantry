import type {
  PageRequest,
  ReadPage,
} from "@kiji-kinetics/operations/waiting-cards";
import { isRecord } from "@kiji-kinetics/std";

export type RoutePage = (request: Request) => Promise<Response>;

type Pressed = Readonly<{
  kind:
    | "done"
    | "closed"
    | "not_taken"
    | "sign_in"
    | "forbidden"
    | "unavailable"
    | "unknown";
}>;

export type PagePress = PageRequest &
  Readonly<{
    isDone?: (answer: Readonly<Record<string, unknown>>) => boolean;
  }>;

export type PageRequests = Readonly<{
  read: ReadPage;
  press: (press: PagePress) => Promise<Pressed>;
}>;

export function pageRequests(
  route: RoutePage,
  request: Request,
  organisationIdRaw: string,
): PageRequests {
  const send = (path: string, init: RequestInit) => {
    const url = new URL(
      `/v1/control/organisations/${encodeURIComponent(organisationIdRaw)}/${path}`,
      request.url,
    );
    const headers = new Headers(request.headers);
    headers.delete("content-length");
    return route(new Request(url, { ...init, headers }));
  };
  return {
    read: async (path, parse) => {
      const response = await send(path, { method: "GET" });
      return response.ok ? parse(await response.json()) : null;
    },
    press: async ({ path, body, isDone }) => {
      try {
        const response = await send(path, {
          method: "POST",
          body: JSON.stringify(body),
        });
        if (!response.ok) return { kind: refusalOf(response.status) };
        const answer: unknown = await response.json();
        return {
          kind:
            isDone === undefined || (isRecord(answer) && isDone(answer))
              ? "done"
              : "unknown",
        };
      } catch {
        return { kind: "unknown" };
      }
    },
  };
}

function refusalOf(status: number): Pressed["kind"] {
  switch (status) {
    case 401:
      return "sign_in";
    case 403:
      return "forbidden";
    case 404:
    case 410:
      return "closed";
    case 429:
    case 503:
      return "unavailable";
    default:
      return status < 500 ? "not_taken" : "unknown";
  }
}
