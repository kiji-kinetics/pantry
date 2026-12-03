import React from "react";
import { Button } from "@kiji-kinetics/ui/index";
import {
  StatusChip,
  formatRelativeTime,
} from "@kiji-kinetics/ui/page-components";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import type {
  CommerceSystem,
  CommerceSystemSync,
} from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/settings-types";

const MESSAGES = defineMessages({
  en: {
    chooseSystem: "Choose Kiji Checkout or connect a Shopify store.",
    productsStockOrders: "Products, stock and orders",
    syncNow: "Sync now",
    syncing: "Syncing",
    behind: "Behind",
    upToDate: "Up to date",
    checking: "Checking products, inventory, and orders…",
    /** The sentence of a sync that is behind ends with a full stop. */
    lastSyncedBehind: (when: string) => `Last synced ${when}.`,
    lastSynced: (when: string) => `Last synced ${when}`,
  },
  ja: {
    chooseSystem: "Kiji Checkout を選ぶか、Shopify ストアを接続してください。",
    productsStockOrders: "商品、在庫、注文",
    syncNow: "今すぐ同期",
    syncing: "同期中",
    behind: "遅れあり",
    upToDate: "最新",
    checking: "商品、在庫、注文を確認しています…",
    lastSyncedBehind: (when) => `最終同期: ${when}`,
    lastSynced: (when) => `最終同期: ${when}`,
  },
});

type CommerceMessages = (typeof MESSAGES)["en"];

export function autoSyncCommerce(
  started: React.MutableRefObject<boolean>,
  behind: boolean,
  sync: () => Promise<void>,
): void {
  if (!behind || started.current) return;
  started.current = true;
  console.info("[commerce] Data is behind. Starting a sync automatically.");
  void sync();
}

export function renderCommerceSystemCard(
  system: CommerceSystem | null,
  sync: () => Promise<void>,
  syncing: boolean,
  canManage: boolean,
  problem: string | null,
): React.ReactNode {
  const messages = MESSAGES[portalLanguage()];
  if (system === null) {
    // A manager gets the choice itself under this card instead.
    return canManage ? null : (
      <p className="empty-state">{messages.chooseSystem}</p>
    );
  }
  const shopify = system.kind === "shopify";
  return (
    <div className="account-list">
      <div className="connection-card">
        <div className="connection-body">
          <div className="connection-head">
            <div className="connection-identity">
              <strong>
                {shopify ? system.shopDomain : messages.productsStockOrders}
              </strong>
              <span>
                {formatCommerceSystemSync(messages, system.sync, syncing)}
              </span>
            </div>
            <div className="connection-status">
              {renderCommerceSystemSyncChip(messages, system.sync, syncing)}
            </div>
          </div>
          {problem === null ? null : (
            <p id="commerce-sync-error" className="error-text" role="alert">
              {problem}
            </p>
          )}
          {shopify || !canManage ? null : (
            <div className="connection-command">
              <Button
                onClick={sync}
                aria-describedby={
                  problem === null ? undefined : "commerce-sync-error"
                }
                disabled={syncing || system.sync.kind === "syncing"}
              >
                {messages.syncNow}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* An in-flight sync command reads as syncing even while the projection still
   says delayed, so auto-sync never flashes "Behind" on its way to current. */

function renderCommerceSystemSyncChip(
  messages: CommerceMessages,
  sync: CommerceSystemSync,
  syncing: boolean,
): React.ReactNode {
  if (syncing)
    return <StatusChip status={{ kind: "info", label: messages.syncing }} />;
  switch (sync.kind) {
    case "syncing":
      return <StatusChip status={{ kind: "info", label: messages.syncing }} />;
    case "delayed":
      return (
        <StatusChip status={{ kind: "warning", label: messages.behind }} />
      );
    case "ready":
      return (
        <StatusChip status={{ kind: "success", label: messages.upToDate }} />
      );
    default:
      return assertNever(sync, "Unexpected settings state");
  }
}

function formatCommerceSystemSync(
  messages: CommerceMessages,
  sync: CommerceSystemSync,
  syncing: boolean,
): string {
  if (syncing) return messages.checking;
  switch (sync.kind) {
    case "syncing":
      return messages.checking;
    case "delayed":
      return messages.lastSyncedBehind(formatRelativeTime(sync.lastSyncedAt));
    case "ready":
      return messages.lastSynced(formatRelativeTime(sync.lastSyncedAt));
    default:
      return assertNever(sync, "Unexpected settings state");
  }
}
