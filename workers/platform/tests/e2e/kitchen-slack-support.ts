// What the Kitchen journeys in Slack share: the Organisation of the Slack
// fixture made active, the role of the Slack person, a browser's upload of
// physics summaries, and the value of a tool output.
import { exports } from "cloudflare:workers";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { isRecord } from "@kiji-kinetics/std";
import { commerceHeaders } from "./commerce-support";
import { fixtureDatabase } from "./organisation-database";
import { ORGANISATION_ID } from "./slack-journey-support";

export async function activateOrganisation(): Promise<void> {
  await fixtureDatabase()
    .prepare(
      "UPDATE organisation_onboarding SET lifecycle = 'active', activation_attempt_id = NULL, readiness_version = NULL, activation_receipt_id = 'receipt_kitchen_sched', activated_at = ? WHERE organisation_id = ?",
    )
    .bind(Date.now(), ORGANISATION_ID)
    .run();
}

export async function setSlackActorRole(
  role: "admin" | "operator" | "viewer",
): Promise<void> {
  await fixtureDatabase()
    .prepare(
      `UPDATE service_role_grant SET role = ?
       WHERE organisation_id = ? AND person_id = 'person_e2e-slack-actor'`,
    )
    .bind(role, ORGANISATION_ID)
    .run();
}

export async function postPhysicsSummaries(
  session: IssuedControlSession,
  summaries: readonly unknown[],
): Promise<Readonly<{ status: number; body: unknown }>> {
  const response = await exports.default.fetch(
    `https://localhost/v1/control/organisations/${ORGANISATION_ID}/bakery/physics-summaries`,
    {
      method: "POST",
      headers: commerceHeaders(session),
      body: JSON.stringify({ summaries }),
    },
  );
  return { status: response.status, body: await response.json() };
}

export function toolValue(raw: string): Record<string, unknown> {
  const message = JSON.parse(JSON.parse(raw) as string) as { output: string };
  const parsed: unknown = JSON.parse(message.output);
  if (!isRecord(parsed)) throw new Error("Expected object tool output");
  return parsed;
}
