import React from "react";
import { createRoot } from "react-dom/client";
import {
  COLLABORATION_PING,
  COLLABORATION_PONG,
  type CollaborationParticipant,
} from "@kiji-kinetics/collaboration";
import type {
  InventoryProductionPlanOutcome,
  InventoryProductionRequest,
  PlanIngredientsView,
} from "@kiji-kinetics/kitchen-control-api";
import {
  ProductionPlanDoc,
  type ProductionPlanSelection,
} from "@kiji-kinetics/production-plan-crdt";
import {
  encodePlanServerMessage,
  parsePlanClientMessage,
  type PlanServerMessage,
} from "@kiji-kinetics/production-plan-crdt/protocol";
import { ProductionPlanPanel } from "@kiji-kinetics/area-commerce/ui/features/commerce/production-plan";
import type { ProductionPlanLine } from "@kiji-kinetics/area-commerce/ui/features/commerce/requests";
import { usePortalTheme } from "@kiji-kinetics/ui/use-portal-theme";
import "@kiji-kinetics/surface-portal/ui/styles.css";

const REQUESTS: readonly InventoryProductionRequest[] = [
  previewRequest("production_request_sesame", "Sesame cookie", 24),
  previewRequest("production_request_financier", "Ginger financier", 36),
  previewRequest("production_request_canele", "Canelé", 18),
  previewRequest("production_request_sable", "Sablé breton", 30),
];
const PEOPLE = ["Aiko", "Ben"] as const;

class PreviewRoom {
  readonly doc = ProductionPlanDoc.create();
  #fault: "none" | "next_save" | "sync_unavailable" = "none";
  readonly sockets = new Map<
    PreviewSocket,
    CollaborationParticipant<ProductionPlanSelection>
  >();

  join(socket: PreviewSocket): void {
    const index = this.sockets.size % PEOPLE.length;
    this.sockets.set(socket, {
      sessionId: crypto.randomUUID(),
      userId: `user_${index}`,
      displayName: PEOPLE[index] ?? "Person",
      state: "viewing",
      selection: null,
      activeAt: Date.now(),
      pointer: null,
    });
  }

  leave(socket: PreviewSocket): void {
    this.sockets.delete(socket);
    this.presence();
  }

  interruptNextSave(): void {
    this.#fault = "next_save";
  }

  interruptConnections(): void {
    for (const socket of [...this.sockets.keys()]) socket.close();
  }

  refuseSynchronization(): void {
    this.#fault = "sync_unavailable";
    for (const socket of this.sockets.keys())
      this.send(socket, { kind: "failure", code: "storage_unavailable" });
  }

  allowSynchronization(): void {
    this.#fault = "none";
  }

  revokeAccess(): void {
    for (const socket of this.sockets.keys())
      this.send(socket, { kind: "failure", code: "access_revoked" });
  }

  receive(socket: PreviewSocket, frame: string): void {
    if (frame === COLLABORATION_PING) return socket.deliver(COLLABORATION_PONG);
    const parsed = parsePlanClientMessage(frame);
    const participant = this.sockets.get(socket);
    if (!parsed.ok || participant === undefined) return;
    const message = parsed.value;
    switch (message.kind) {
      case "sync_request": {
        if (this.#fault === "sync_unavailable") {
          this.send(socket, { kind: "failure", code: "storage_unavailable" });
          return;
        }
        const vector = this.doc.stateVector();
        const update = this.doc.syncUpdate(message.stateVector);
        if (!vector.ok || !update.ok) return;
        this.send(socket, {
          kind: "sync_response",
          serverStateVector: vector.value,
          missingUpdate: update.value,
          documentRevision: 1,
          generation: 1,
          access: "edit",
          sessionId: participant.sessionId,
        });
        this.presence();
        return;
      }
      case "submit_update": {
        if (this.#fault === "next_save") {
          this.#fault = "none";
          socket.deliver("interrupted plan frame");
          return;
        }
        if (!this.doc.apply(message.update).ok) return;
        this.send(socket, {
          kind: "update_accepted",
          updateId: message.updateId,
        });
        for (const peer of this.sockets.keys())
          if (peer !== socket)
            this.send(peer, {
              kind: "update_broadcast",
              update: message.update,
            });
        return;
      }
      case "presence_update":
        this.sockets.set(socket, {
          ...participant,
          state: message.state,
          selection: message.selection,
          activeAt: Date.now(),
        });
        this.presence();
        return;
      case "pointer_update":
        return;
    }
  }

  presence(): void {
    const participants = [...this.sockets.values()];
    for (const socket of this.sockets.keys())
      this.send(socket, { kind: "presence_changed", participants, agents: [] });
  }

  send(socket: PreviewSocket, message: PlanServerMessage): void {
    socket.deliver(encodePlanServerMessage(message));
  }
}

const room = new PreviewRoom();

class PreviewSocket extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readyState = PreviewSocket.CONNECTING;

  constructor(_url: string) {
    super();
    room.join(this);
    setTimeout(this.#open.bind(this), 80);
  }

  send(data: string): void {
    setTimeout(room.receive.bind(room, this, data), 60);
  }

  close(): void {
    if (this.readyState === PreviewSocket.CLOSED) return;
    this.readyState = PreviewSocket.CLOSED;
    room.leave(this);
    this.dispatchEvent(new Event("close"));
  }

  deliver(data: string): void {
    if (this.readyState !== PreviewSocket.OPEN) return;
    setTimeout(this.#message.bind(this, data), 40);
  }

  #open(): void {
    this.readyState = PreviewSocket.OPEN;
    this.dispatchEvent(new Event("open"));
  }

  #message(data: string): void {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
}
Object.defineProperty(window, "WebSocket", { value: PreviewSocket });

async function acceptPreview(
  _organisationId: string,
  _locationId: string,
  lines: readonly ProductionPlanLine[],
): Promise<readonly InventoryProductionPlanOutcome[]> {
  await new Promise((resolve) => setTimeout(resolve, 400));
  return lines.map((line) => {
    const request = REQUESTS.find((item) => item.id === line.requestId);
    return {
      requestId: line.requestId,
      revised:
        request !== undefined &&
        String(request.quantity.amount) !== line.quantity,
      outcome: "accepted",
      quantity: { amount: Number(line.quantity), scale: 0, unit: "each" },
    };
  });
}

const BATCH_PIECES = 24;
const USED = [
  { inventoryItemId: "inventory_butter", item: "Butter", grams: 480 },
  { inventoryItemId: "inventory_sugar", item: "Sugar", grams: 360 },
] as const;
const STOCK_GRAMS = 2_000;

async function readIngredientsPreview(): Promise<PlanIngredientsView> {
  await new Promise((resolve) => setTimeout(resolve, 200));
  const planned = new Map(
    room.doc.read().lines.map((line) => [line.requestId, line.quantity]),
  );
  const batches = REQUESTS.reduce(
    (sum, { id, quantity }) =>
      sum +
      Math.ceil(Number(planned.get(id) ?? quantity.amount) / BATCH_PIECES),
    0,
  );
  return {
    checked: USED.length,
    countedAll: true,
    short: USED.flatMap(({ inventoryItemId, item, grams }) => {
      const needed = batches * grams;
      return needed <= STOCK_GRAMS
        ? []
        : [
            {
              inventoryItemId,
              item,
              unit: "gram" as const,
              needed: String(needed),
              inStock: String(STOCK_GRAMS),
              missing: String(needed - STOCK_GRAMS),
            },
          ];
    }),
    more: false,
  };
}

function Preview(): React.ReactNode {
  const { theme, toggleTheme } = usePortalTheme();
  return (
    <main
      className="stock-page"
      data-theme={theme}
      style={{ padding: "1.5rem", display: "grid", gap: "1.5rem" }}
    >
      <header>
        <h1>Production plan preview</h1>
        <p>
          Each panel is one person's page. Change a quantity in one panel and
          watch the other panel.
        </p>
        <button type="button" onClick={toggleTheme}>
          Switch theme
        </button>
      </header>
      <section aria-label="Connection faults">
        <h2>Connection faults</h2>
        <p>
          Interrupt a save before it reaches the room, or refuse synchronization
          until automatic retries stop. Allow synchronization before retrying.
        </p>
        <div className="stock-operation-actions">
          <button type="button" onClick={room.interruptNextSave.bind(room)}>
            Interrupt next save
          </button>
          <button type="button" onClick={room.interruptConnections.bind(room)}>
            Disconnect pages
          </button>
          <button type="button" onClick={room.refuseSynchronization.bind(room)}>
            Refuse synchronization
          </button>
          <button type="button" onClick={room.allowSynchronization.bind(room)}>
            Allow synchronization
          </button>
          <button type="button" onClick={room.revokeAccess.bind(room)}>
            Revoke access
          </button>
        </div>
      </section>
      {PEOPLE.map((person) => (
        <section key={person} aria-label={`${person}'s page`}>
          <h2>{person}'s page</h2>
          <ProductionPlanPanel
            organisationId="organisation_preview"
            locationId="location_cafe"
            locationName="Café"
            requests={REQUESTS}
            settledRequestIds={[]}
            canOperate
            accept={acceptPreview}
            readIngredients={readIngredientsPreview}
            onAccepted={() => undefined}
          />
        </section>
      ))}
    </main>
  );
}

function previewRequest(
  id: string,
  name: string,
  amount: number,
): InventoryProductionRequest {
  return {
    id,
    revision: 1,
    itemId: `item_${id}`,
    name,
    locationId: "location_cafe",
    locationName: "Café",
    recipeId: `recipe_${id}`,
    recipeRevision: 1,
    quantity: { amount, scale: 0, unit: "each" },
    neededBy: "2026-10-20T06:00:00.000Z",
    status: "requested",
    batches: [],
  };
}

const root = document.getElementById("root");
if (root !== null) createRoot(root).render(<Preview />);
