import type { CommerceToolReads } from "@kiji-kinetics/area-commerce-contract/server/tool-reads";
import { requireSessionExecution } from "@kiji-kinetics/agent/actors/session-execution-admission";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import { outsideWrittenFlowLabel } from "@kiji-kinetics/authority/policy/index";
import { runtimeFetch } from "@kiji-kinetics/kernel/runtime-fetch";
import { readGoogleProfilePage } from "../../google-profile/page";
import type { GoogleProfileToolRead } from "./services";

/**
 * `google_profile_read` (Plan 105): the Google Maps section of the Menu Designer
 * page, for the person of the turn. It asks what the page asks: a staff
 * member, and the read of the shop's products. The profile holds text that
 * a person outside the Organisation can change on Google, so the observation
 * carries the outside-written label (Plan 89).
 */
export async function readGoogleProfileForEmbeddedHarness(
  commerce: CommerceToolReads,
  context: SessionToolContext,
): Promise<GoogleProfileToolRead> {
  const { env, storage, execution, lease, assignment } = context;
  const work = await commerce.prepareStaffPageWork(
    env,
    execution,
    lease,
    assignment,
    "product",
    "Google profile",
  );
  await requireSessionExecution(execution, lease);
  const page = await readGoogleProfilePage(
    {
      env,
      db: execution.scope.database,
      organisationId: execution.scope.organisationId,
      merchant: work.context,
      fetcher: runtimeFetch,
      now: Date.now(),
    },
    false,
  );
  await requireSessionExecution(execution, lease);
  if (!page.ok) throw new Error("Google profile unavailable");
  const {
    ok: _ok,
    canManage: _canManage,
    locations: _locations,
    ...value
  } = page.value;
  await commerce.admitCommerceReadObservation(
    storage,
    lease,
    {
      ...work.prepared,
      label: await outsideWrittenFlowLabel(work.prepared.label),
    },
    value,
    page.value.readAt ?? 0,
    "Google profile",
  );
  return value;
}
