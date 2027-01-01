import { useLatestRead } from "@kiji-kinetics/ui/index";
import {
  NO_PHOTOS,
  ProductPhotosIndexProvider,
} from "@kiji-kinetics/ui/product-photos";
import React from "react";
import { readProductPhotos } from "./product-photo-requests";

export function ProductPhotosProvider(
  props: Readonly<{ organisationId: string; children: React.ReactNode }>,
): React.ReactNode {
  const { organisationId } = props;
  const load = React.useCallback(
    () => readProductPhotos(organisationId),
    [organisationId],
  );
  const { read } = useLatestRead(load);
  return (
    <ProductPhotosIndexProvider
      value={read.kind === "ready" ? read.value : NO_PHOTOS}
    >
      {props.children}
    </ProductPhotosIndexProvider>
  );
}
