import type { AuthorizedOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError } from "@kiji-kinetics/control/worker/http";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  parseControlSessionId,
  type ControlSessionId,
} from "@kiji-kinetics/kernel/ids";
import { parseUserId, type UserId } from "@kiji-kinetics/control-api/ids";
import type { ControlRole } from "@kiji-kinetics/tenancy/data/control-plane";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  SOCKET_SILENCE_LIMIT_MS,
  acceptSocket,
  closeSocket,
  openSockets,
  socketLastSeenAt,
  socketRouteTag,
} from "@kiji-kinetics/actor-runtime/actors/hibernatable-sockets";
import { isNonNegativeInteger, isRecord } from "@kiji-kinetics/std";
import { socketSessionAccess } from "./socket-session-access";

const ACCESS_REVOKED_CODE = 4403;

type Attachment = Readonly<{
  route: Readonly<{ kind: string }>;
  controlSessionId: ControlSessionId;
  userId: UserId;
  openedAt: number;
}>;

export type SignalPage = Readonly<{ socket: WebSocket; userId: UserId }>;

export class SessionSignalSockets {
  readonly #kind: string;
  readonly #userTag: string;
  readonly #role: ControlRole;
  readonly #perUser: number;
  readonly #refusals: Readonly<{ exhausted: string; unavailable: string }>;

  constructor(
    spec: Readonly<{
      kind: string;
      userTag: string;
      role: ControlRole;
      perUser: number;
      refusals: Readonly<{ exhausted: string; unavailable: string }>;
    }>,
  ) {
    this.#kind = spec.kind;
    this.#userTag = spec.userTag;
    this.#role = spec.role;
    this.#perUser = spec.perUser;
    this.#refusals = spec.refusals;
  }

  readonly handler = {
    receive(socket: WebSocket): void {
      closeSocket(socket, 1003, "unexpected_message");
    },
    closed(): void {},
  };

  owns(socket: WebSocket): boolean {
    return this.#attachment(socket) !== null;
  }

  async open(
    ctx: DurableObjectState,
    authorized: AuthorizedOrganisationRequest,
  ): Promise<Response> {
    const session = authorized.authenticated.session;
    const tag = await this.#tagOf(session.userId);
    if (openSockets(ctx, tag).length >= this.#perUser)
      return controlError(this.#refusals.exhausted, 429);
    const attachment: Attachment = {
      route: { kind: this.#kind },
      controlSessionId: session.controlSessionId,
      userId: session.userId,
      openedAt: Date.now(),
    };
    return (
      acceptSocket(ctx, [this.#kind, tag], attachment) ??
      controlError(this.#refusals.unavailable, 503)
    );
  }

  pages(ctx: DurableObjectState): readonly SignalPage[] {
    return this.#open(ctx).map(({ socket, attachment }) => ({
      socket,
      userId: attachment.userId,
    }));
  }

  signalAll(ctx: DurableObjectState, signal: string): number {
    const sockets = openSockets(ctx, this.#kind);
    sendSignal(sockets, signal);
    return sockets.length;
  }

  async signalUser(
    ctx: DurableObjectState,
    userId: UserId,
    signal: string,
  ): Promise<void> {
    sendSignal(openSockets(ctx, await this.#tagOf(userId)), signal);
  }

  async sweep(
    ctx: DurableObjectState,
    env: Env,
    scope: OrganisationExecutionScope,
  ): Promise<void> {
    const now = Date.now();
    for (const { socket, attachment } of this.#open(ctx)) {
      if (
        now - socketLastSeenAt(ctx, socket, attachment.openedAt) >
        SOCKET_SILENCE_LIMIT_MS
      ) {
        closeSocket(socket, 1001, "silent");
        continue;
      }
      const access = await socketSessionAccess({
        env,
        scope,
        controlSessionId: attachment.controlSessionId,
        userId: attachment.userId,
        action: "disclose",
        requiredRole: this.#role,
      });
      if (access.kind === "refused")
        closeSocket(socket, ACCESS_REVOKED_CODE, "access_revoked");
    }
  }

  #open(
    ctx: DurableObjectState,
  ): Readonly<{ socket: WebSocket; attachment: Attachment }>[] {
    const open = [];
    for (const socket of openSockets(ctx, this.#kind)) {
      const attachment = this.#attachment(socket);
      if (attachment === null) closeSocket(socket, 1011, "invalid_attachment");
      else open.push({ socket, attachment });
    }
    return open;
  }

  #tagOf(userId: UserId): Promise<string> {
    return socketRouteTag(this.#userTag, userId);
  }

  #attachment(socket: WebSocket): Attachment | null {
    const value: unknown = socket.deserializeAttachment();
    if (
      !isRecord(value) ||
      !isRecord(value.route) ||
      value.route.kind !== this.#kind ||
      typeof value.controlSessionId !== "string" ||
      typeof value.userId !== "string" ||
      !isNonNegativeInteger(value.openedAt)
    )
      return null;
    const controlSessionId = parseControlSessionId(value.controlSessionId);
    const userId = parseUserId(value.userId);
    if (!controlSessionId.ok || !userId.ok) return null;
    return {
      route: { kind: this.#kind },
      controlSessionId: controlSessionId.value,
      userId: userId.value,
      openedAt: value.openedAt,
    };
  }
}

export function sendSignal(
  sockets: readonly WebSocket[],
  signal: string,
): void {
  for (const socket of sockets) {
    try {
      socket.send(signal);
    } catch {}
  }
}
