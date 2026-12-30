import { SessionSignalSockets } from "@kiji-kinetics/agent/actors/session-signal-sockets";

export const ORDER_QUEUE_SOCKETS = new SessionSignalSockets({
  kind: "order_queue",
  userTag: "order_queue_user",
  role: "operator",
  perUser: 20,
  refusals: {
    exhausted: "order_queue_sockets_exhausted",
    unavailable: "order_queue_signal_unavailable",
  },
});
