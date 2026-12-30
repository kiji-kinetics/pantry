export type AgentRole = "coordinator" | "specialist";

export function isAgentRole(value: unknown): value is AgentRole {
  return value === "coordinator" || value === "specialist";
}
