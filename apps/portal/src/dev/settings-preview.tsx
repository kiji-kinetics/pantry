import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import "@kiji-kinetics/surface-portal/ui/styles.css";
import {
  EMPTY_AGENT_OPERATIONS_SNAPSHOT,
  type AgentOperationsSnapshot,
} from "@kiji-kinetics/commerce-control-api/portal/agent-operations";
import type {
  OrganisationInvitation,
  OrganisationMember,
} from "@kiji-kinetics/control-api/portal/settings";
import type { KitchenScreensView } from "@kiji-kinetics/control-api/portal/kitchen-screens";
import type { OutsideAppsView } from "@kiji-kinetics/control-api/portal/outside-apps";
import type {
  WorkspaceSettingsCommand,
  WorkspaceSettingsCommandResult,
} from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/settings-types";
import {
  AgentOperationsRoute,
  ConnectedAppsSection,
  KitchenScreensSection,
  WorkspaceSettingsRoute,
} from "@kiji-kinetics/surface-portal/ui/page-code";
import { WorkspacePageHeading } from "@kiji-kinetics/surface-portal/ui/workspace-navigation";
import { SignIn } from "@kiji-kinetics/surface-portal/ui/portal-shell";
import { PortalFrame } from "@kiji-kinetics/surface-portal/ui/shell";

const root = document.getElementById("root");
if (root === null || !import.meta.env.DEV)
  throw new Error("Settings preview is development-only.");

const params = new URL(window.location.href).searchParams;
const page = params.get("page") ?? "settings";
const scenario = params.get("scenario");
if (params.get("theme") === "dark")
  document.documentElement.dataset.portalTheme = "dark";
document.cookie = "pantry_csrf=preview; path=/";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 20, 9);

const MEMBERS: readonly OrganisationMember[] = [
  member("user_pta", "Pta", "pta@nuki.example", "owner"),
  member("user_mika", "Mika Sato", "mika@nuki.example", "admin"),
  member("user_ren", "Ren Ito", "ren@nuki.example", "operator"),
  member("user_yui", "Yui Mori", "yui@nuki.example", "viewer"),
];

const INVITATIONS: readonly OrganisationInvitation[] = [
  {
    kind: "pending",
    organisationInvitationId: "invitation_kai",
    invitedEmail: "kai@nuki.example",
    role: "operator",
    createdAt: NOW - DAY,
    expiresAt: NOW + 6 * DAY,
  },
];

const AREAS: AgentOperationsSnapshot = {
  ...EMPTY_AGENT_OPERATIONS_SNAPSHOT,
  areas: [
    {
      areaId: "area_cafe",
      name: "Cafe operations",
      purpose: "Daily café service",
      lifecycle: "active",
    },
    {
      areaId: "area_online",
      name: "Online shop",
      purpose: "Orders and stock for delivery",
      lifecycle: "active",
    },
  ],
  responsibilityScopes: [
    {
      scopeId: "scope_menu",
      organisationId: "organisation_preview",
      areaId: "area_cafe",
      scope: { kind: "commerce_list", listId: "menu_today" },
      lifecycle: "published",
      revision: 1,
      publishedAt: NOW - 3 * DAY,
    },
  ],
};

function member(
  userId: string,
  displayName: string,
  email: string,
  role: OrganisationMember["role"],
): OrganisationMember {
  return {
    kind: "active",
    userId,
    personId: `person_${userId}`,
    role,
    email,
    displayName,
    createdAt: NOW - 60 * DAY,
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const CONNECTED_APPS: OutsideAppsView = {
  allowed: scenario !== "archived",
  mayManage: scenario !== "viewer",
  address: "https://pantry.nuki.example/mcp/organisation_preview",
  connections: [
    {
      connectionId: "connection_claude",
      app: "Claude",
      person: "Pta",
      mine: true,
      connectedAt: new Date(NOW - 9 * DAY).toISOString(),
      lastUsedAt: new Date(NOW - DAY).toISOString(),
      reads: [
        {
          en: "Sales",
          ja: "売上",
          lastUsedAt: new Date(NOW - DAY).toISOString(),
        },
      ],
    },
  ],
  more: false,
};

const KITCHEN_CODE = "K7M2QX";
let kitchenScreens: KitchenScreensView["screens"] = [];

function changeKitchenScreens(url: string, sent: string): Response {
  const { input } = JSON.parse(sent);
  if (url.endsWith(".remove"))
    kitchenScreens = kitchenScreens.filter(
      ({ screenId }) => screenId !== input.screenId,
    );
  else if (input.code !== KITCHEN_CODE)
    return json(
      {
        ok: false,
        error: "kitchen_screen_code_unknown",
        words: {
          en: "No tablet shows that code now.",
          ja: "そのコードを表示しているタブレットがありません。",
        },
      },
      404,
    );
  else
    kitchenScreens = [
      ...kitchenScreens,
      {
        screenId: `kscreen_${kitchenScreens.length}`,
        name: input.name,
        pairedBy: "Pta",
        pairedAt: new Date(NOW).toISOString(),
        signedInUntil: new Date(NOW + 30 * DAY).toISOString(),
      },
    ];
  return json({ ok: true, outcome: {} });
}

window.fetch = async function previewFetch(input, init): Promise<Response> {
  const url = input instanceof Request ? input.url : String(input);
  if (url.endsWith("/reads/kitchen_screens.read"))
    return json({
      ok: true,
      view: { mayManage: scenario !== "viewer", screens: kitchenScreens },
    });
  if (url.includes("/operations/kitchen_screen."))
    return changeKitchenScreens(url, String(init?.body));
  if (url.endsWith("/reads/outside_apps.read"))
    return json({ ok: true, view: CONNECTED_APPS });
  return json({
    ok: true,
    metadata: {
      kind: "enumerated",
      organisationId: "organisation_preview",
      merchantId: "merchant_preview",
      merchantRevision: 1,
      entityTypes: [],
      fields: [],
      lists: [],
      views: [],
    },
  });
};

type AreasProps = React.ComponentProps<typeof AgentOperationsRoute>;

async function refuseInPreview(): Promise<never> {
  throw new Error("Changes are not saved in the preview.");
}

const AREAS_TRANSPORT: AreasProps["transport"] = {
  read: async () => ({ ok: true, operations: AREAS }),
  mutate: refuseInPreview,
  readRevisions: refuseInPreview,
};

const COMMERCE_OPERATIONS: AreasProps["commerceOperations"] = {
  previewTrackingBatch: refuseInPreview,
  proposeAction: refuseInPreview,
};

const SETTINGS_TRANSPORT = {
  read: async () => ({
    members: MEMBERS,
    invitations: INVITATIONS,
    lifecycle:
      scenario === "archived" ? ("archived" as const) : ("active" as const),
    configurationVersion: 7,
  }),
  execute: async (
    _organisationId: string,
    _configurationVersion: number,
    { kind }: WorkspaceSettingsCommand,
  ): Promise<WorkspaceSettingsCommandResult> =>
    kind === "invite_member" || kind === "renew_invitation_link"
      ? { kind: "invitation_link", acceptanceHref: "#invitation-preview" }
      : { kind: "applied" },
};

function Frame(props: {
  readonly page: "settings";
  readonly children: React.ReactNode;
}): React.ReactNode {
  return (
    <PortalFrame
      identity={{ kind: "ready", displayName: "Pta", logout: async () => {} }}
      organisation={{
        organisationHandle: "nuki",
        name: "Nuki Inc.",
        choices: [],
      }}
      workspace={{
        organisationHandle: "nuki",
        workspaceHandle: "cafe",
        name: "Cafe operations",
        choices: [],
      }}
      chat={null}
      sidebar={{ activePage: props.page, chatOpen: false, footer: null }}
    >
      <WorkspacePageHeading
        workspace={{ organisationHandle: "nuki", workspaceHandle: "cafe" }}
        page={props.page}
        resourceId={null}
        chatOpen={false}
      />
      <React.Suspense fallback={null}>{props.children}</React.Suspense>
    </PortalFrame>
  );
}

function PreviewPage(): React.ReactNode {
  switch (page) {
    case "sign-in":
      return <SignIn />;
    default: {
      const role =
        scenario === "admin"
          ? "admin"
          : scenario === "viewer"
            ? "viewer"
            : "owner";
      const canManage = role !== "viewer";
      return (
        <Frame page="settings">
          <WorkspaceSettingsRoute
            organisationId="organisation_preview"
            refreshKey="preview"
            organisation={{ name: "Nuki Inc.", lifecycle: "active", role }}
            canManage={canManage}
            transport={SETTINGS_TRANSPORT}
            sections={
              <>
                <KitchenScreensSection organisationId="organisation_preview" />
                <ConnectedAppsSection organisationId="organisation_preview" />
                {canManage ? (
                  <AgentOperationsRoute
                    organisationId="organisation_preview"
                    page="areas"
                    canManage
                    commerceActionBusy={false}
                    refreshKey="preview"
                    loadAction={refuseInPreview}
                    transport={AREAS_TRANSPORT}
                    commerceOperations={COMMERCE_OPERATIONS}
                  />
                ) : null}
              </>
            }
          />
        </Frame>
      );
    }
  }
}

createRoot(root).render(
  <BrowserRouter>
    <PreviewPage />
  </BrowserRouter>,
);
