import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import "@kiji-kinetics/surface-portal/ui/styles.css";
import { OrderQueueRoute } from "@kiji-kinetics/area-cafe/ui/features/order-queue/route";

const root = document.getElementById("root");
if (root === null || !import.meta.env.DEV)
  throw new Error("Order queue preview is development-only.");
const organisationId =
  new URL(window.location.href).searchParams.get("organisation") ??
  "organisation_order_queue_preview";
createRoot(root).render(
  <React.StrictMode>
    <BrowserRouter>
      <main style={{ padding: 24 }}>
        <OrderQueueRoute organisationId={organisationId} />
      </main>
    </BrowserRouter>
  </React.StrictMode>,
);
