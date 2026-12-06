import { HOST_PROTOCOL_VERSION } from "./execution-bundle.ts";
import type { ExecutionHost, HostReply } from "./host-protocol.ts";
import { EMPTY_SESSION, sessionStep, type Session } from "./host-session.ts";
import type { CellTransport } from "./native/cell-adapter.ts";

export * from "./host-protocol.ts";
export type { Fault, Session } from "./host-session.ts";

/**
 * Builds the host behind the host protocol over one controller transport.
 * It holds one session (`host-session.ts`), and one run at a time. A request
 * that it cannot honour is refused with its reason and changes nothing. A
 * fault ends the run: the caller disposes the host, which closes the cells,
 * and continues from the last save.
 *
 * The host owns the queue. A request starts when the one before it has its
 * reply, so two requests never share the controller, on any transport.
 */
export function createExecutionHost(transport: CellTransport): ExecutionHost {
  let session: Session = EMPTY_SESSION;
  let last: Promise<unknown> = Promise.resolve();

  async function next(request: unknown): Promise<HostReply> {
    const step = await sessionStep(transport, session, request);
    session = step.session;
    return step.reply;
  }

  return {
    protocolVersion: HOST_PROTOCOL_VERSION,
    handle(request) {
      // `sessionStep` does not throw, so the queue never stops.
      const reply = last.then(next.bind(null, request));
      last = reply;
      return reply;
    },
  };
}
