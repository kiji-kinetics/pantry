import {
  readOvenSave,
  type OvenRunSource,
} from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import { RunArtifactStore } from "../production-run/run-artifact-store";
import { visitSharedArtifacts } from "@kiji-kinetics/production-simulation/simulator/shared-artifact-batches";
import type { ResumableDocument } from "@kiji-kinetics/production-simulation";
import {
  readExactWorkspaceRun,
  parsePersistentSnapshot,
  readSharedRunArtifact,
} from "./workspace-runs-api";
import type { Variant } from "@kiji-kinetics/type-utils";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

const SHARED_RUN_TEXT = defineMessages({
  en: { choose: "Choose a persistent production run." },
  ja: { choose: "常設オーブンの製造の実行を選んでください。" },
});

/** Opening a shared run retains verified files in browser storage for a fresh worker. */
export async function openPersistentWorkspaceRun(
  organisationId: string,
  id: string,
  read: (path: string) => Promise<unknown>,
): Promise<Variant<OvenRunSource, "snapshot">> {
  const snapshot = await readExactWorkspaceRun(organisationId, id, read);
  if (snapshot.kind !== "persistent-production")
    throw new Error(SHARED_RUN_TEXT[portalLanguage()].choose);
  const parsed = await parsePersistentSnapshot(snapshot);
  if (parsed.kind === "embedded") return parsed.source;
  const store = await RunArtifactStore.create();
  await visitSharedArtifacts(
    parsed.document.artifacts,
    retainSharedArtifact.bind(null, organisationId, id, read, store),
  );
  const opened = await readOvenSave(
    { kind: "saved", document: parsed.document, artifacts: [] },
    store.files,
    snapshot.name,
  );
  if (!opened.ok) throw new Error(opened.error);
  return opened.value;
}

async function retainSharedArtifact(
  organisationId: string,
  id: string,
  read: (path: string) => Promise<unknown>,
  store: RunArtifactStore,
  entry: ResumableDocument["artifacts"][number],
): Promise<void> {
  const artifact = await readSharedRunArtifact(organisationId, id, entry, read);
  await store.retain(artifact.digest, artifact.file);
}
