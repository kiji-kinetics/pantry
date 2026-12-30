import { Type, type Static } from "typebox";
import { OpenObject, SafeInteger } from "@kiji-kinetics/contract-schema";
import {
  inPersonTerminalTransportSchema,
  paymentProviderAccountBindingSchema,
} from "./commerce-records.ts";
import {
  commerceMerchantIdSchema,
  organisationIdSchema,
  providerDeliveryIdSchema,
  resourceIdSchema,
} from "./identifiers.ts";
import { moneySchema } from "./money.ts";
import { commerceTimestampSchema } from "./provenance.ts";

const terminalTargetSchema = Type.Union([
  OpenObject({
    kind: Type.Literal("sandbox_simulated"),
    testDeviceId: resourceIdSchema,
  }),
  OpenObject({
    kind: Type.Literal("paired_physical"),
    providerDeviceId: resourceIdSchema,
  }),
  OpenObject({
    kind: Type.Literal("lan_gateway_device"),
    gatewayId: resourceIdSchema,
    deviceSourceKey: resourceIdSchema,
  }),
  OpenObject({
    kind: Type.Literal("square_pos_app"),
  }),
]);
export type TerminalTarget = Static<typeof terminalTargetSchema>;

const terminalRetirementReasonSchema = Type.Union([
  Type.Literal("replaced"),
  Type.Literal("revoked"),
  Type.Literal("connection_removed"),
]);
export type TerminalRetirementReason = Static<
  typeof terminalRetirementReasonSchema
>;

const terminalAssignmentStateSchema = Type.Union([
  OpenObject({ kind: Type.Literal("active") }),
  OpenObject({
    kind: Type.Literal("retired"),
    reason: terminalRetirementReasonSchema,
    retiredAt: commerceTimestampSchema,
  }),
]);
export type TerminalAssignmentState = Static<
  typeof terminalAssignmentStateSchema
>;

const terminalAssignmentSchema = OpenObject({
  assignmentId: resourceIdSchema,
  organisationId: organisationIdSchema,
  merchantId: commerceMerchantIdSchema,
  pantryLocationId: resourceIdSchema,
  account: paymentProviderAccountBindingSchema,
  providerLocationId: resourceIdSchema,
  target: terminalTargetSchema,
  transport: inPersonTerminalTransportSchema,
  adapterVersion: Type.String(),
  revision: SafeInteger,
  state: terminalAssignmentStateSchema,
});
export type TerminalAssignment = Static<typeof terminalAssignmentSchema>;

const terminalDeviceHealthSchema = Type.Union([
  Type.Literal("unknown"),
  Type.Literal("available"),
  Type.Literal("unavailable"),
]);
export type TerminalDeviceHealth = Static<typeof terminalDeviceHealthSchema>;

const terminalHealthSourceSchema = Type.Union([
  Type.Literal("provider_readback"),
  Type.Literal("simulated_target"),
]);
export type TerminalHealthSource = Static<typeof terminalHealthSourceSchema>;

const terminalPairingAttemptStateSchema = Type.Union([
  OpenObject({
    kind: Type.Literal("open"),
    pairingCodeId: resourceIdSchema,
    expiresAt: commerceTimestampSchema,
  }),
  OpenObject({
    kind: Type.Literal("paired"),
    providerDeviceId: resourceIdSchema,
    pairedAt: commerceTimestampSchema,
  }),
  OpenObject({
    kind: Type.Literal("expired"),
    expiredAt: commerceTimestampSchema,
  }),
  OpenObject({
    kind: Type.Literal("cancelled"),
    cancelledAt: commerceTimestampSchema,
  }),
]);
export type TerminalPairingAttemptState = Static<
  typeof terminalPairingAttemptStateSchema
>;

const terminalPairingAttemptSchema = OpenObject({
  attemptId: resourceIdSchema,
  organisationId: organisationIdSchema,
  merchantId: commerceMerchantIdSchema,
  pantryLocationId: resourceIdSchema,
  account: paymentProviderAccountBindingSchema,
  providerLocationId: resourceIdSchema,
  state: terminalPairingAttemptStateSchema,
});
export type TerminalPairingAttempt = Static<
  typeof terminalPairingAttemptSchema
>;

const terminalPaymentLifecycleSchema = Type.Union([
  OpenObject({ kind: Type.Literal("pending") }),
  OpenObject({ kind: Type.Literal("in_progress") }),
  OpenObject({ kind: Type.Literal("completed"), paymentId: resourceIdSchema }),
  OpenObject({ kind: Type.Literal("cancelled") }),
  OpenObject({ kind: Type.Literal("failed") }),
]);
export type TerminalPaymentLifecycle = Static<
  typeof terminalPaymentLifecycleSchema
>;

const terminalPaymentObservationSchema = OpenObject({
  providerDeliveryId: providerDeliveryIdSchema,
  providerAccountId: Type.String(),
  terminalCheckoutId: resourceIdSchema,
  providerLocationId: resourceIdSchema,
  deviceId: resourceIdSchema,
  amount: moneySchema,
  lifecycle: terminalPaymentLifecycleSchema,
  observedAt: commerceTimestampSchema,
});
export type TerminalPaymentObservation = Static<
  typeof terminalPaymentObservationSchema
>;
