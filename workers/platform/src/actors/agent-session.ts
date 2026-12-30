import { SESSION_TOOL_WIRING } from "../agent-tools/session-wiring";
import { authorizeChatHarnessLease } from "@kiji-kinetics/conversation/chat/turn-access";
import type {
  SessionInboxTurnsRpc,
  TransientEmailTurnRequest,
  TransientEvalTurnRequest,
  TransientMailAssistantRequest,
  TransientWhatsAppTurnRequest,
} from "@kiji-kinetics/area-inbox/server/actors/inbox-turns/rpc";
import {
  prepareTransientEmailTurn,
  prepareTransientEvalTurn,
  prepareTransientMailAssistant,
  prepareTransientWhatsAppTurn,
} from "@kiji-kinetics/area-inbox/server/actors/inbox-turns/session-turns";
import {
  prepareTransientReceiptRead,
  type SessionBooksTurnsRpc,
  type TransientReceiptReadRequest,
} from "@kiji-kinetics/area-books/server/actors/receipt-read-turn";
import { ACTOR_MACHINES } from "./actor-machines";
import { SessionActor } from "@kiji-kinetics/agent/actors/session/session-actor";
import type { SessionToolWiring } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import { registerSessionTurnAccess } from "@kiji-kinetics/agent/actors/session-turn-access";

registerSessionTurnAccess(authorizeChatHarnessLease);

export class SessionDO
  extends SessionActor
  implements SessionInboxTurnsRpc, SessionBooksTurnsRpc
{
  protected sessionTools(): SessionToolWiring {
    return SESSION_TOOL_WIRING;
  }

  protected actorMachines() {
    return ACTOR_MACHINES;
  }

  async runTransientEmailTurn(input: TransientEmailTurnRequest) {
    return this.trackTransientTurn(
      prepareTransientEmailTurn.bind(null, this.transientHost(), input),
    );
  }

  async runTransientEvalTurn(input: TransientEvalTurnRequest) {
    return this.trackTransientTurn(
      prepareTransientEvalTurn.bind(null, this.transientHost(), input),
    );
  }

  async runTransientMailAssistant(input: TransientMailAssistantRequest) {
    return this.trackTransientTurn(
      prepareTransientMailAssistant.bind(null, this.transientHost(), input),
    );
  }

  async runTransientWhatsAppTurn(input: TransientWhatsAppTurnRequest) {
    return this.trackTransientTurn(
      prepareTransientWhatsAppTurn.bind(null, this.transientHost(), input),
    );
  }

  async runTransientReceiptRead(input: TransientReceiptReadRequest) {
    return this.trackTransientTurn(
      prepareTransientReceiptRead.bind(null, this.transientHost(), input),
    );
  }
}

declare module "@kiji-kinetics/kernel/env" {
  interface Env {
    SESSION: DurableObjectNamespace<SessionDO>;
  }
}
