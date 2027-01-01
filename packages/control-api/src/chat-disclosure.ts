export type ChatDisclosureFailure =
  | Readonly<{
      kind: "rejected";
      code: "chat_history_forbidden";
      reason: "source_policy_denied" | "access_changed";
    }>
  | Readonly<{
      kind: "rejected";
      code: "project_reference_unavailable";
      reason: "source_policy_denied";
    }>
  | Readonly<{
      kind: "rejected";
      code: "chat_history_unavailable";
      reason: "evidence_unavailable";
    }>
  | Readonly<{
      kind: "rejected";
      code: "chat_running";
      reason: "execution_busy";
    }>;
