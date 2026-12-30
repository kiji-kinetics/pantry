import React from "react";
import { createRoot } from "react-dom/client";
import {
  showRequestedPhysicsEvidence,
  WorkflowDemoApp,
} from "@kiji-kinetics/surface-portal/ui/workflow-demo";
import { ProductPhotosIndexProvider } from "@kiji-kinetics/ui/product-photos";
import { installChatPreviewFetch } from "./chat-preview-data";
import { SHOP_PHOTO_INDEX } from "./shop-photos";

installChatPreviewFetch();
showRequestedPhysicsEvidence(window.location.search);

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <React.StrictMode>
      <ProductPhotosIndexProvider value={SHOP_PHOTO_INDEX}>
        <WorkflowDemoApp />
      </ProductPhotosIndexProvider>
    </React.StrictMode>,
  );
