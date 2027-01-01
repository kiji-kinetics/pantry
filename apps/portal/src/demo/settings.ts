import type { AiBalanceView } from "@kiji-kinetics/control-api/portal/ai-balance";
import type { AiUseView } from "@kiji-kinetics/control-api/portal/ai-use";
import type { BillingView } from "@kiji-kinetics/control-api/portal/billing";
import type { JevFeaturesView } from "@kiji-kinetics/control-api/portal/jev-features";
import type { KitchenScreensView } from "@kiji-kinetics/control-api/portal/kitchen-screens";
import type { OutsideAppsView } from "@kiji-kinetics/control-api/portal/outside-apps";
import { isRecord } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";

import { isRead, ok, type DemoArea } from "./answers";
import { LOCATIONS } from "./catalogue";
import { checkoutProfiles } from "./checkout";
import { iso } from "./clock";
import { demoText } from "./language";
import { DEMO_BAKER, DEMO_PERSON } from "./shop";
import { ORGANISATION_ID, ORGANISATION_NAME } from "./workspace";

const TEXT = demoText(
  defineMessages({
    en: {
      testPayment: "Successful payment",
      ovenWall: "Oven wall",
    },
    ja: {
      testPayment: "決済の成功",
      ovenWall: "オーブン前",
    },
  }),
);

const MONTH_FREE = 1_000_000;
const HOUR = 3_600_000;

function nextMonth(): number {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
}

function jevFeatures(): JevFeaturesView {
  return {
    funding: "pantry_platform",
    keyAvailable: true,
    mailClassification: {
      enabled: true,
      mailboxes: [
        {
          integrationAccountId: "account_demo_gmail",
          displayName: "hello@demo.example",
          covered: true,
        },
      ],
    },
    relatedCases: { enabled: true, mode: "metadata_only", sourceCount: 1 },
    screenRelevance: { enabled: false },
    allowance: {
      usedMicrousd: 142_000,
      limitMicrousd: MONTH_FREE,
      resetsAt: nextMonth(),
      reached: false,
    },
    paidUse: {
      enabled: false,
      spendingLimitMinor: 500,
      spentMinor: 0,
      limitReached: false,
      highestSpendingLimitMinor: 1_000,
      priced: true,
      paymentReady: true,
    },
  };
}

function billing(): BillingView {
  return {
    plan: {
      id: "beta",
      name: "Beta",
      freeJevUseMicrousd: MONTH_FREE,
      highestSpendingLimitMinor: 1_000,
      chatHistory: null,
    },
    sales: null,
    open: true,
    paymentState: "none",
    freeUse: {
      usedMicrousd: 142_000,
      limitMicrousd: MONTH_FREE,
      resetsAt: nextMonth(),
    },
    paidUse: {
      enabled: false,
      spentMinor: 0,
      spendingLimitMinor: 500,
      limitReached: false,
    },
  };
}

const AI_BALANCE: AiBalanceView = {
  balance: {
    state: "ready",
    currency: "JPY",
    leftMinor: 820,
    totalMinor: 2_000,
    amounts: [
      {
        kind: "plan",
        leftMinor: 820,
        endsAt: new Date(nextMonth()).toISOString(),
      },
    ],
    more: false,
  },
};

function aiUse(month: unknown): AiUseView {
  const now = new Date();
  const first = (offset: number): string =>
    new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1),
    ).toISOString();
  const offset = month === "last" ? -1 : 0;
  return {
    start: first(offset),
    end: first(offset + 1),
    of: "organisation",
    currency: "JPY",
    amounts: "charged",
    answers: 214,
    amountMinor: 1_180,
    work: {
      list: [
        { work: "chat", answers: 79, amountMinor: 496, sharePercent: 42 },
        { work: "slack", answers: 49, amountMinor: 295, sharePercent: 25 },
        { work: "email", answers: 61, amountMinor: 283, sharePercent: 24 },
        { work: "receipt", answers: 25, amountMinor: 106, sharePercent: 9 },
      ],
      more: false,
    },
    members: {
      list: [
        {
          kind: "member",
          personId: "person_demo_owner",
          name: DEMO_PERSON.displayName,
          answers: 104,
          amountMinor: 602,
          sharePercent: 51,
        },
        {
          kind: "member",
          personId: "person_demo_baker",
          name: DEMO_BAKER.displayName,
          answers: 49,
          amountMinor: 295,
          sharePercent: 25,
        },
        {
          kind: "automatic",
          personId: null,
          name: null,
          answers: 61,
          amountMinor: 283,
          sharePercent: 24,
        },
      ],
      more: false,
    },
    projects: {
      list: [
        {
          kind: "project",
          projectId: "project_demo_default",
          name: ORGANISATION_NAME,
          answers: 153,
          amountMinor: 897,
          sharePercent: 76,
        },
        {
          kind: "none",
          projectId: null,
          name: null,
          answers: 61,
          amountMinor: 283,
          sharePercent: 24,
        },
      ],
      more: false,
    },
  };
}

function terminalOperations(): object {
  return {
    terminalOperations: {
      schemaVersion: "pantry.terminal-operations.v2",
      organisationId: ORGANISATION_ID,
      generatedAt: iso(Date.now()),
      counters: [
        {
          pantryLocationId: "main-counter",
          blockedReason: null,
          assignment: {
            assignmentId: "assignment_demo",
            revision: 1,
            merchantId: "merchant_demo",
            integrationAccountId: "account_demo_square",
            capabilityRevision: 1,
            capabilityCurrent: true,
            providerLocationId: "location_demo",
            targetKind: "sandbox_simulated",
            deviceId: "device_terminal",
            adapterVersion: "1",
            environment: "development",
            healthIsObservable: false,
          },
          credentialHealth: "active",
          paymentsLinked: true,
        },
      ],
      unreadableAssignments: 0,
    },
    configuration: {
      kind: "ready",
      merchantId: "merchant_demo",
      environment: "development",
      pantryLocations: [
        {
          pantryLocationId: "main-counter",
          currency: "JPY",
          supportedItems: [],
        },
      ],
      squareAccounts: [
        {
          integrationAccountId: "account_demo_square",
          providerAccountId: "square_demo",
          displayName: ORGANISATION_NAME,
          locations: [
            {
              providerLocationId: "location_demo",
              displayName: LOCATIONS.shop.name,
              country: "JP",
              currency: "JPY",
            },
          ],
        },
      ],
      testDevices: [
        {
          testDeviceId: "sandbox_success",
          label: TEXT.testPayment,
          expectedOutcome: "success",
        },
      ],
    },
  };
}

function connectedApps(): OutsideAppsView {
  const now = Date.now();
  const read = (en: string, ja: string, hoursAgo: number) => ({
    en,
    ja,
    lastUsedAt: iso(now - hoursAgo * HOUR),
  });
  const sales = read("Sales", "売上", 2);
  const recipes = read("Recipes", "レシピ", 30);
  return {
    allowed: true,
    mayManage: true,
    address: "https://pantry.demo.example/mcp/demo-shop",
    connections: [
      {
        connectionId: "connection_demo_claude",
        app: "Claude",
        person: DEMO_PERSON.displayName,
        mine: true,
        connectedAt: iso(now - 12 * 24 * HOUR),
        lastUsedAt: sales.lastUsedAt,
        reads: [sales, read("Shop day", "店舗の1日", 26)],
      },
      {
        connectionId: "connection_demo_chatgpt",
        app: "ChatGPT",
        person: DEMO_BAKER.displayName,
        mine: false,
        connectedAt: iso(now - 5 * 24 * HOUR),
        lastUsedAt: recipes.lastUsedAt,
        reads: [recipes],
      },
    ],
    more: false,
  };
}

function kitchenScreens(): KitchenScreensView {
  const now = Date.now();
  return {
    mayManage: true,
    screens: [
      {
        screenId: "kscreen_demo",
        name: TEXT.ovenWall,
        pairedBy: DEMO_PERSON.displayName,
        pairedAt: iso(now - 9 * 24 * HOUR),
        signedInUntil: iso(now + 30 * 24 * HOUR),
      },
    ],
  };
}

export const settingsArea: DemoArea = (request) => {
  if (request.path === "/reads/kitchen_screens.read")
    return ok({ view: kitchenScreens() });
  if (request.path === "/reads/outside_apps.read")
    return ok({ view: connectedApps() });
  if (request.path === "/reads/ai_balance.read")
    return ok({ view: AI_BALANCE });
  if (request.path === "/reads/ai_use.read" && isRecord(request.body))
    return ok({ view: aiUse(request.body.month) });
  if (!isRead(request)) return null;
  switch (request.path) {
    case "/jev-features":
      return ok({ value: jevFeatures() });
    case "/billing":
      return ok({ value: billing() });
    case "/commerce/terminal-operations":
      return ok(terminalOperations());
    case "/commerce/checkout-profiles":
      return ok(checkoutProfiles());
    case "/integrations/typesafe":
      return ok({
        value: {
          connection: { kind: "disconnected", revision: 0 },
          credentialConfigured: false,
        },
      });
    case "/inference/claude":
      return ok({
        connection: { kind: "connected", connectionId: "connection_demo" },
        authorization: { kind: "idle" },
      });
    default:
      return null;
  }
};
