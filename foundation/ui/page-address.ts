import type React from "react";
import {
  isConversationId,
  type ConversationId,
} from "@kiji-kinetics/control-api/ids";
import type { To } from "react-router";

type ChatRouteState = Readonly<{ chatReturnPath: string }>;

type RouterLocation = Readonly<{
  pathname: string;
  search: string;
  state: unknown;
}>;

export function chatConversationId(search: string): ConversationId | null {
  const raw = new URLSearchParams(search).get("conversation");
  return isConversationId(raw) ? raw : null;
}

export function chatRouteState(
  pathname: string,
  search: string,
): ChatRouteState {
  return { chatReturnPath: `${pathname}${search}` };
}

export function parseChatReturnPath(state: unknown): string | null {
  if (typeof state !== "object" || state === null) return null;
  const path = Reflect.get(state, "chatReturnPath");
  if (typeof path !== "string" || !path.startsWith("/portal/")) return null;
  return path;
}

export function pageAddress(
  location: RouterLocation,
): Readonly<{ pathname: string; search: string }> {
  const returnPath = parseChatReturnPath(location.state);
  if (returnPath === null)
    return { pathname: location.pathname, search: location.search };
  const url = new URL(returnPath, window.location.origin);
  return { pathname: url.pathname, search: url.search };
}

export function pageNavigation(
  location: RouterLocation,
  chatOpen: boolean,
  href: string,
): Readonly<{ to: To; state?: ChatRouteState }> {
  const url = new URL(href, window.location.origin);
  if (!chatOpen || url.pathname === location.pathname) return { to: href };
  return {
    to: { pathname: location.pathname, search: location.search },
    state: chatRouteState(url.pathname, url.search),
  };
}

export function pageLink(
  location: RouterLocation,
  href: string,
): Readonly<{ to: To; state?: ChatRouteState }> {
  if (parseChatReturnPath(location.state) === null) return { to: href };
  const url = new URL(href, window.location.origin);
  return {
    to: { pathname: location.pathname, search: location.search },
    state: chatRouteState(url.pathname, url.search),
  };
}

export function isPrimaryNavigationClick(event: React.MouseEvent): boolean {
  return !(
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    event.button !== 0
  );
}
