import { SessionSignalSockets } from "@kiji-kinetics/agent/actors/session-signal-sockets";

/**
 * The order queue pages of an Organisation (Plan 97 phase 2): one socket for
 * each page that shows the list or the kitchen screen. A socket carries only
 * what changed (`OrderQueueChange`), and the page reads the queue again.
 */
export const ORDER_QUEUE_SOCKETS = new SessionSignalSockets({
  kind: "order_queue",
  userTag: "order_queue_user",
  role: "operator",
  // One staff sign-in can serve several tablets of a shop.
  perUser: 20,
  refusals: {
    exhausted: "order_queue_sockets_exhausted",
    unavailable: "order_queue_signal_unavailable",
  },
});
