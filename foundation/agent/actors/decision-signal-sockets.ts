import { SessionSignalSockets } from "./session-signal-sockets";

export const DECISION_SOCKETS = new SessionSignalSockets({
  kind: "decisions",
  userTag: "decision_user",
  role: "viewer",
  perUser: 20,
  refusals: {
    exhausted: "decision_sockets_exhausted",
    unavailable: "decision_signal_unavailable",
  },
});
