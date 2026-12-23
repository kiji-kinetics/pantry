import {
  COSTS_SURFACE,
  KITCHEN_SURFACE,
  PORTAL_SURFACE,
  REGISTER_SURFACE,
  SCREEN_SURFACE,
  isConversationId,
  pageViewCommandSurface,
  sharedChatMayCarry,
  type PageViewCommand,
  type SurfacePageCommandV1,
} from "@kiji-kinetics/control-api";
import type { BakeryBrowserContext } from "@kiji-kinetics/bakery-model/bakery-context";
import type { HarnessTurnLease } from "@kiji-kinetics/contracts";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import { type OrganisationId } from "@kiji-kinetics/kernel/ids";
import { parseUserId } from "@kiji-kinetics/control-api/ids";
import type { OrganisationAccess } from "@kiji-kinetics/tenancy/organisation-access/access";
import { dispatchBakerySurfaceEffect } from "../../actors/bakery-surface-effect";
import { timelineVisibleMessages } from "@kiji-kinetics/conversation/chat/conversation";
import { readConversation } from "@kiji-kinetics/conversation/chat/store";
import { BakeryContextRequestError } from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import { requireLiveBakeryAuthority } from "./handlers";

/**
 * Runs one Portal page view command in the person's browser (Plan 87 phase 4):
 * Costs & margins, the Kitchen Pie Pastry Bench, Café › Register, the read
 * of the page on the screen and the navigation of the Portal frame. A page
 * command goes only to a page that the person's current message carried, and
 * that each reader of the chat may open: a chip that was off keeps the page
 * out, and the command names that page instance. A
 * navigation goes to the frame of the chat's browser. Each travels through
 * the Kitchen outbox, with its receipt, recovery and push signal.
 */
export async function executePageViewForHarness(
  authority: {
    readonly db: OrganisationDatabase;
    readonly accountAccess: OrganisationAccess;
    readonly storage: DurableObjectStorage;
    readonly organisationId: OrganisationId;
    readonly sessionId: string;
    readonly requestId: string;
    readonly lease: HarnessTurnLease;
    readonly browserContext: BakeryBrowserContext;
    readonly agentLabel: () => Promise<string>;
    readonly announceEffect: () => void;
  },
  command: PageViewCommand,
  callId: string,
): Promise<unknown> {
  const surface = pageViewCommandSurface(command);
  const pageName = PAGE_NAMES[surface];
  const requester = authority.lease.requestAuthority;
  if (
    requester.kind !== "control" ||
    authority.browserContext.kind === "unavailable"
  )
    throw new BakeryContextRequestError(
      `This request has no eligible browser. Open chat in the Portal to use ${pageName} commands.`,
    );
  const binding = authority.browserContext.binding;
  // A navigation goes to the Portal frame, whatever page the message
  // carried. Every other command needs the page of the person's message.
  const target =
    surface === PORTAL_SURFACE
      ? null
      : await currentPageTarget(
          authority.db,
          authority.organisationId,
          requester.userId,
          binding.conversationId,
          surface,
          command.name,
        );
  if (surface !== PORTAL_SURFACE && target === null)
    throw new BakeryContextRequestError(
      surface === SCREEN_SURFACE
        ? "The person's current message carries no page that holds a state in their browser. Read what the page shows with page_read."
        : `The person's current message does not carry ${pageName}. Ask them to send it from the page with the screen chip on.`,
    );
  await requireLiveBakeryAuthority(
    authority.db,
    authority.storage,
    authority.organisationId,
    authority.lease,
    authority.accountAccess,
    {
      allowOperator:
        surface === REGISTER_SURFACE ||
        surface === SCREEN_SURFACE ||
        surface === PORTAL_SURFACE,
    },
  );
  const pageCommand = surfacePageCommand(
    command,
    binding,
    target,
    await authority.agentLabel(),
  );
  const dispatched = await dispatchBakerySurfaceEffect({
    db: authority.db,
    storage: authority.storage,
    organisationId: authority.organisationId,
    sessionId: authority.sessionId,
    requestId: authority.requestId,
    userId: requester.userId,
    lease: authority.lease,
    callId,
    command: pageCommand,
    announce: authority.announceEffect,
  });
  return {
    ...dispatched,
    saveVerification: { kind: "none" },
    scenarioSaveResult: { kind: "none" },
  };
}

const PAGE_NAMES = {
  [COSTS_SURFACE]: "Costs & margins",
  [REGISTER_SURFACE]: "Café Register",
  [KITCHEN_SURFACE]: "Kitchen Pastry Bench",
  [SCREEN_SURFACE]: "the page on the screen",
  [PORTAL_SURFACE]: "Portal navigation",
} as const;

/** The page instance that a page command names. */
type PageTarget = { readonly surfaceSessionId: string; readonly epoch: number };

/** The page command of a view command, on the page that it names. */
function surfacePageCommand(
  command: PageViewCommand,
  binding: SurfacePageCommandV1["binding"],
  target: PageTarget | null,
  agentLabel: string,
): SurfacePageCommandV1 {
  const base = {
    kind: "page_command",
    schemaVersion: 1,
    binding,
    agentLabel,
  } as const;
  if (command.name === "open_page")
    return { ...base, surface: PORTAL_SURFACE, command };
  if (target === null) throw new Error("A page command needs its page");
  switch (command.name) {
    case "read_screen":
      return { ...base, surface: SCREEN_SURFACE, target, command };
    case "configure_pastry_bench":
    case "prepare_pastry_bench":
      return { ...base, surface: KITCHEN_SURFACE, target, command };
    case "register_add_item":
    case "register_update_line":
    case "register_remove_line":
    case "register_clear_basket":
      return { ...base, surface: REGISTER_SURFACE, target, command };
    case "open_tab":
    case "filter_category":
    case "select_product":
      return { ...base, surface: COSTS_SURFACE, target, command };
  }
}

/**
 * The page instance of the person's current message, as admitted, when it
 * is the page of the command and lists the command. A chat can be shared
 * after the message was sent, so its readers are checked again here (FND-07).
 */
async function currentPageTarget(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  userId: string,
  conversationId: string,
  surface: Exclude<
    ReturnType<typeof pageViewCommandSurface>,
    typeof PORTAL_SURFACE
  >,
  commandName: PageViewCommand["name"],
): Promise<PageTarget | null> {
  if (!isConversationId(conversationId)) return null;
  const user = parseUserId(userId);
  if (!user.ok) return null;
  const stored = await readConversation(
    db,
    { organisationId, userId: user.value },
    conversationId,
  );
  if (stored === null) return null;
  const message = timelineVisibleMessages(stored.conversation).findLast(
    (candidate) => candidate.kind === "user",
  );
  const observation =
    message?.kind === "user" ? message.surfaceObservation : undefined;
  if (
    observation === undefined ||
    (surface !== SCREEN_SURFACE && observation.surface !== surface) ||
    observation.instance === null ||
    !observation.commands.includes(commandName) ||
    (stored.sharing.visibility !== "private" &&
      !sharedChatMayCarry(observation.surface))
  )
    return null;
  return {
    surfaceSessionId: observation.instance.surfaceSessionId,
    epoch: observation.instance.epoch,
  };
}
