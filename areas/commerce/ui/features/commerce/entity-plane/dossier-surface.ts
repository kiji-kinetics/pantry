import type { SurfaceSource } from "@kiji-kinetics/control-api";
import type { CommerceEntity } from "@kiji-kinetics/commerce-contracts";
import {
  pageSurfaceRecord,
  useSurfaceRecord,
  useSurfaceSources,
} from "@kiji-kinetics/ui/features/surface-observation";
import type { CommerceEntityDossierModel } from "./models";

export function useDossierSurface(
  page: "products" | "orders" | "suppliers",
  model: CommerceEntityDossierModel,
  label: string,
): void {
  useSurfaceRecord(
    page,
    pageSurfaceRecord(page, model.entity.reference.entityId, label),
  );
  useSurfaceSources(dossierSources(page, model));
}

function dossierSources(
  page: "products" | "orders" | "suppliers",
  model: CommerceEntityDossierModel,
): SurfaceSource[] {
  const open = model.entity.reference.entityId;
  const sources: SurfaceSource[] = [
    {
      kind: pageSurfaceRecord(page, open, "-").kind,
      id: open,
      revision: String(model.entity.revision),
    },
  ];
  for (const entity of model.traversal.entities) {
    if (entity.reference.entityId !== open) sources.push(entitySource(entity));
  }
  return sources;
}

function entitySource(entity: CommerceEntity): SurfaceSource {
  return {
    kind: entity.reference.typeId,
    id: entity.reference.entityId,
    revision: String(entity.revision),
  };
}
