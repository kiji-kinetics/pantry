import type { MachineDefinition } from "@kiji-kinetics/std/state-machine";

export const SQUARE_CONNECTION_MACHINE = {
  name: "square_connection",
  owner: "services/commerce/src/payments/square/square-connection.ts",
  store: { table: "square_connection", key: "merchant_id", column: "state" },
  states: {
    connected: {
      kind: "initial",
      meaning:
        "Square accepts the token, and it holds every scope that Commerce uses.",
      exit: { kind: "person", surface: "portal_integrations" },
    },
    scope_missing: {
      kind: "intermediate",
      meaning:
        "Square accepts the token, but it lacks a scope that Commerce uses, for example PAYOUTS_READ.",
      exit: { kind: "person", surface: "portal_integrations" },
    },
    refresh_failed: {
      kind: "intermediate",
      meaning:
        "Square refused to refresh the token. The token works until it expires.",
      exit: { kind: "person", surface: "portal_integrations" },
    },
    revoked: {
      kind: "intermediate",
      meaning:
        "Square refuses the token: the seller removed the application in Square.",
      exit: { kind: "person", surface: "portal_integrations" },
    },
  },
  transitions: [
    {
      event: "grant",
      from: ["connected", "scope_missing", "refresh_failed", "revoked"],
      to: "connected",
      by: ["partner", "system"],
      guards: [],
    },
    {
      event: "grant_without_scope",
      from: ["connected", "scope_missing", "refresh_failed", "revoked"],
      to: "scope_missing",
      by: ["partner", "system"],
      guards: [],
    },
    {
      event: "scope_refused",
      from: ["connected", "scope_missing"],
      to: "scope_missing",
      by: ["provider"],
      guards: [],
    },
    {
      event: "refresh_refused",
      from: ["connected", "scope_missing", "refresh_failed"],
      to: "refresh_failed",
      by: ["provider"],
      guards: [],
    },
    {
      event: "token_refused",
      from: ["connected", "scope_missing", "refresh_failed", "revoked"],
      to: "revoked",
      by: ["provider"],
      guards: [],
    },
  ],
} as const satisfies MachineDefinition;

export type SquareConnectionState =
  keyof typeof SQUARE_CONNECTION_MACHINE.states;
export type SquareConnectionEvent =
  (typeof SQUARE_CONNECTION_MACHINE.transitions)[number]["event"];
