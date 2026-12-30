import { sha256Hex } from "@kiji-kinetics/std";
import { parseCaseId, type CaseId } from "./ids";

export async function deriveStableCaseId(
  stableIdentity: string,
): Promise<Readonly<{ digest: string; caseId: CaseId }> | null> {
  if (stableIdentity.length === 0) return null;
  const digest = (await sha256Hex(stableIdentity)).slice(0, 32);
  const caseId = parseCaseId(`case_${digest}`);
  return caseId.ok ? { digest, caseId: caseId.value } : null;
}
