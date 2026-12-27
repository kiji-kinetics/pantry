import {
  resolveCanvasCollaborationAgent,
  resolveCollaborationAgent,
} from "@kiji-kinetics/collaboration/worker/collaboration-agent";
import { sessionTurnExecution } from "@kiji-kinetics/conversation/chat/turn-access";
import {
  type MenuDraftEdit,
  type MenuDraftRead,
} from "../../actors/menu-draft";
import { MenuDraftRequestError } from "@kiji-kinetics/area-cafe-contract/server/request-errors";
import {
  type MenuBoardAgentTranslation,
  type MenuBoardEdit,
  type MenuBoardEditResult,
} from "../../actors/menu-boards";
import type {
  MenuBoardElement,
  MenuBoardTranslationWrite,
} from "@kiji-kinetics/menu-board-crdt";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  menuBoardTexts,
  withoutBoardTranslations,
} from "./menu-draft-agent-read";
import { MenuBoardRequestError } from "@kiji-kinetics/area-cafe-contract/server/request-errors";
import {
  readCafeImageContents,
  readCafeImages,
} from "@kiji-kinetics/area-cafe-contract/server/media";
import { PicturedValue } from "@kiji-kinetics/agent-tools/picture-result";
import type { Env } from "@kiji-kinetics/kernel/env";
import { takeMenuBoardScreenshot } from "../../menu-board-screenshot";
import type { MenuStockItem } from "@kiji-kinetics/area-cafe-contract/server/menu-options";
import { readMenuStockItems } from "../../menu-option-import";
import { readPublishedCafeMenu } from "../../control/routes/menu-screens";
import type { HarnessTurnLease } from "@kiji-kinetics/contracts";
import { requireActiveOrganisationActorAtPlacement } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { MenuBoardOrganisationActor } from "@kiji-kinetics/area-cafe-contract/server/menu-board-commands";
import {
  SessionExecutionAdmission,
  requireSessionExecution,
} from "@kiji-kinetics/agent/actors/session-execution-admission";
import { preflightHarnessTurnLease } from "@kiji-kinetics/agent/actors/agent-session-harness-authority";
import type { CatalogExecutionContext } from "@kiji-kinetics/agent-tools/catalog/execute";
import type {
  MenuBoardArchiveRequest,
  MenuBoardCreateRequest,
  MenuBoardScreenshotRequest,
} from "./drafts";
import { readSessionTurnFlowBinding as readPersistedSessionTurnFlowBinding } from "@kiji-kinetics/agent/actors/agent-session-information-flow";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { assertNever, encodeBase64 } from "@kiji-kinetics/std";
import {
  MENU_BOARD_LAYOUTS,
  MENU_BOARD_SCREEN_SIZES,
  menuBoardCanvasRects,
} from "@kiji-kinetics/menu-board-crdt/board";
import {
  collaborationEditDeadline,
  collaborationMember,
  storedAccessEnded,
  type StoredAccessEnded,
  type ToolEffect,
} from "@kiji-kinetics/tool-handlers/agent-tools/session-support";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";

export async function readMenuDraftForEmbeddedHarness(
  context: SessionToolContext,
): Promise<MenuDraftRead> {
  const { storage, execution, lease } = context;
  await requireSessionExecution(execution, lease);
  const organisationId = execution.scope.organisationId;
  await requireLiveMenuDraftAuthority(execution, storage, lease);
  const organisation = await organisationActor(context);
  await requireSessionExecution(execution, lease);
  const result = await organisation.readMenuDraft({ organisationId });
  if (!result.ok) {
    if (result.error.code === "not_started")
      throw new MenuDraftRequestError(
        "There is no menu draft: nobody opened the Menu Designer yet. This is not an outage. menu_publication_read gives the menu that guests see now, with its items and prices.",
      );
    throw new Error(`Menu draft unavailable: ${result.error.code}`);
  }
  await requireLiveMenuDraftAuthority(execution, storage, lease);
  return result.value;
}

/**
 * Plan 108 phase 3: the shop's active stock items, which an option's stock
 * effect names, for menu_draft_read. It has the read check of the menu.
 */
export async function readMenuStockItemsForEmbeddedHarness(
  context: SessionToolContext,
): Promise<readonly MenuStockItem[]> {
  const { storage, execution, lease } = context;
  await requireSessionExecution(execution, lease);
  await requireLiveMenuDraftAuthority(execution, storage, lease);
  const items = await readMenuStockItems(context.env, execution.scope);
  await requireSessionExecution(execution, lease);
  if (items === "unavailable") throw new Error("Stock items unavailable");
  return items;
}

/**
 * The translations that an agent writes into the shared menu (Plan 103). The
 * call passes the check of a person who can edit, and the exit check for
 * content that goes into a shared draft. Each other change of the menu is the
 * operation `menu_draft.edit` (FND-12). It has no commerce effect:
 * publication is a separate approved action.
 */
export async function editMenuDraftForEmbeddedHarness(
  context: SessionToolContext,
  edit: MenuDraftEdit,
  operationId: string,
  boundary: CatalogExecutionContext,
): Promise<ToolEffect<MenuDraftRead | StoredAccessEnded>> {
  const { execution, lease, assignment, storage } = context;
  const deadlineAt = collaborationEditDeadline(
    storage,
    lease,
    boundary,
    Date.now(),
  );
  return sharedMenuEffect(
    context,
    { draft: "Menu draft", resourceScope: "menu-draft:cafe-menu" },
    async (organisation, member) => {
      const result = await organisation.editMenuDraft({
        agent: await resolveCollaborationAgent(execution.scope, assignment),
        execution: sessionTurnExecution(lease),
        organisationId: execution.scope.organisationId,
        edit,
        operationId: turnOperationId(lease, operationId),
        userId: member.userId,
        deadlineAt,
      });
      if (result.ok) return result.value;
      if (result.error.code === "stored_access_ended")
        return storedAccessEnded("menu draft");
      if (result.error.code === "record_conflict")
        throw new MenuDraftRequestError(
          "That section, item, option group or option is not in the menu now. Read the menu again before you choose a new edit.",
        );
      if (result.error.code === "invalid_document_shape")
        throw new MenuDraftRequestError(
          "That change breaks a rule of the menu. An option group has a minimum from 0 to its maximum and a maximum from 1 to 12, an item has at most 4 different option groups, and a price change is a whole number from 0 to 1000000. Read the menu again and correct the edit.",
        );
      if (result.error.code === "collection_limit")
        throw new MenuDraftRequestError(
          "The menu is full: it has at most 20 sections, 200 items, 20 option groups and 12 options in a group. Remove one first.",
        );
      throw new Error(`Menu draft edit failed: ${result.error.code}`);
    },
  );
}

type OrganisationActor = Awaited<ReturnType<typeof organisationActor>>;

function organisationActor(context: SessionToolContext) {
  return requireActiveOrganisationActorAtPlacement({
    env: context.env,
    organisationId: context.execution.scope.organisationId,
    placement: context.execution.scope.placement,
    now: Date.now(),
  });
}

/** One operation of one turn: the same call of a later turn is another one. */
function turnOperationId(lease: HarnessTurnLease, operationId: string): string {
  return JSON.stringify([
    lease.session.sessionId,
    lease.turn.turnId,
    operationId,
  ]);
}

/**
 * An agent's change of a shared menu document: the menu draft or a board.
 * It passes the check of a person who can edit, and the exit check for
 * content that goes into a shared draft. It has no commerce effect: a person
 * publishes, and a price is an approved action. `change` runs after the
 * turn's lease and the Session's execution pass again.
 */
async function sharedMenuEffect<Value>(
  context: SessionToolContext,
  target: Readonly<{
    draft: "Menu draft" | "Menu board";
    resourceScope: string;
  }>,
  change: (
    organisation: OrganisationActor,
    member: Awaited<ReturnType<typeof collaborationMember>>,
  ) => Promise<Value>,
): Promise<ToolEffect<Value>> {
  const { storage, execution, lease } = context;
  await requireLiveMenuDraftAuthority(execution, storage, lease);
  const member = await collaborationMember(
    execution.scope.database,
    execution.scope.organisationId,
    lease,
    "edit",
  );
  return {
    kind: "shared_draft",
    member,
    unavailable: `${target.draft} information-flow authority unavailable`,
    draft: {
      shared: "every_member",
      edit: {
        draft: target.draft,
        capabilityId: CAPABILITY_KEYS.commerceMenuDraftEdit,
        integrationAccountId: "platform",
        resourceScope: target.resourceScope,
      },
    },
    run: async () => {
      const active = preflightHarnessTurnLease(storage, lease, Date.now());
      if (!active.ok)
        throw new Error(
          `${target.draft} edit authority expired: ${active.error.code}`,
        );
      const organisation = await organisationActor(context);
      await requireSessionExecution(execution, lease);
      const value = await change(organisation, member);
      await requireSessionExecution(execution, lease);
      return value;
    },
  };
}

/** The boards that an agent reads, with the menu copy and the live menu. */
async function readBoards(context: SessionToolContext, boardId: string | null) {
  const { env, storage, execution, lease } = context;
  await requireSessionExecution(execution, lease);
  const organisationId = execution.scope.organisationId;
  await requireLiveMenuDraftAuthority(execution, storage, lease);
  const organisation = await organisationActor(context);
  await requireSessionExecution(execution, lease);
  const [result, published] = await Promise.all([
    organisation.readMenuBoards({ organisationId, boardId }),
    readPublishedCafeMenu(env, organisationId),
  ]);
  if (!result.ok) {
    if (result.error.code === "menu_board_missing") {
      throw new MenuBoardRequestError(
        "That board does not exist. Call menu_board_read with boardId null to list the boards.",
      );
    }
    throw new Error(`Menu boards unavailable: ${result.error.code}`);
  }
  await requireLiveMenuDraftAuthority(execution, storage, lease);
  return { ...result.value, published };
}

/** The most bytes of library images that one screenshot carries. */
const SCREENSHOT_IMAGE_BYTES = 12 * 1024 * 1024;

/**
 * A screenshot of one board's draft for an agent, as a screen shows it, with
 * the faults that the page measured. It has the checks of the board read.
 */
export async function screenshotMenuBoardForEmbeddedHarness(
  context: SessionToolContext,
  request: MenuBoardScreenshotRequest,
): Promise<PicturedValue> {
  const { env, execution, lease, storage } = context;
  const { boards, menu, published } = await readBoards(
    context,
    request.boardId,
  );
  const [read] = boards;
  if (read === undefined) throw new Error("The board read gave no board");
  const { board, documentRevision } = read;
  const images = await screenshotImages(
    env,
    execution.scope.organisationId,
    board.elements,
  );
  const facts = published?.facts ?? null;
  const taken = await takeMenuBoardScreenshot(env, {
    board: {
      title: board.title,
      layout: board.layout,
      style: board.style,
      elements: board.elements,
    },
    menu,
    facts,
    languages: request.languages,
    images,
  });
  await requireLiveMenuDraftAuthority(execution, storage, lease);
  if (!taken.ok)
    throw new MenuBoardRequestError(
      taken.error.code === "busy"
        ? "The browser that takes the screenshot is busy. Call menu_board_screenshot one more time. If it is busy again, tell the person that you did not see the menu."
        : "The screenshot is not available now. Do not say that you looked at the menu: tell the person that you did not see it.",
    );
  return new PicturedValue(
    {
      boardId: request.boardId,
      documentRevision,
      title: board.title,
      screenshot:
        "The picture with this answer shows this draft. A later edit is not in it.",
      ...taken.value.report,
      unplacedElements: board.unplaced.length,
      prices:
        facts === null
          ? "The shop did not answer, so the picture shows no price."
          : facts.entries.length === 0
            ? "The café serves no menu now: it is closed, or no menu is published. So the picture shows no price."
            : "The live prices. An item that is not on the published menu shows none.",
    },
    [taken.value.picture],
  );
}

/**
 * The library images that a board places, as data addresses by media ID. The
 * report of the page names an image that is not here as missing.
 */
async function screenshotImages(
  env: Env,
  organisationId: OrganisationId,
  elements: readonly MenuBoardElement[],
): Promise<Readonly<Record<string, string>>> {
  const mediaIds = new Set(
    elements.flatMap((element) =>
      element.kind === "image" ? [element.mediaId] : [],
    ),
  );
  if (mediaIds.size === 0) return {};
  const contents = await readCafeImageContents(
    env,
    organisationId,
    mediaIds,
    SCREENSHOT_IMAGE_BYTES,
  );
  return Object.fromEntries(
    [...contents].map(([mediaId, { bytes, contentType }]) => [
      mediaId,
      `data:${contentType};base64,${encodeBase64(bytes)}`,
    ]),
  );
}

/**
 * Plan 40B phase 4: the shop's menu boards for an agent, with the menu items
 * that they name and each item's live price, deal and availability. A board
 * holds no price; the prices here are the ones that the screens show now.
 */
export async function readMenuBoardsForEmbeddedHarness(
  context: SessionToolContext,
  request: Readonly<{ boardId: string | null }>,
): Promise<unknown> {
  const { env, execution, lease, storage } = context;
  const { boards, archivedBoards, menu, published } = await readBoards(
    context,
    request.boardId,
  );
  const images = await readCafeImages(env, execution.scope.organisationId);
  await requireLiveMenuDraftAuthority(execution, storage, lease);
  const facts = published?.facts ?? null;
  const live = new Map(
    (facts?.entries ?? []).map((entry) => [entry.menuEntryId, entry]),
  );
  const languages = menu.languages ?? [];
  return {
    boards: boards.map((board) => ({
      boardId: board.boardId,
      documentRevision: board.documentRevision,
      title: board.board.title,
      layout: board.board.layout,
      style: board.board.style,
      // Plan 103 D10: `texts` gives each translation once, with its state.
      elements: board.board.elements.map(withoutBoardTranslations),
      unplaced: board.board.unplaced.map(withoutBoardTranslations),
      texts: menuBoardTexts(board.board, languages),
      // Plan 40B phase 5, slice 8: where each element of a free canvas
      // shows, with the elements of each stack placed.
      canvasRects: MENU_BOARD_LAYOUTS[board.board.layout].canvas
        ? Object.fromEntries(
            menuBoardCanvasRects(
              [...board.board.elements, ...board.board.unplaced],
              MENU_BOARD_SCREEN_SIZES[
                MENU_BOARD_LAYOUTS[board.board.layout].shape
              ],
              MENU_BOARD_SCREEN_SIZES[
                MENU_BOARD_LAYOUTS[board.board.layout].shape
              ],
            ),
          )
        : null,
      comments: board.comments,
      versions: board.versions.slice(0, 20),
      release: board.release,
      screens: board.screens,
    })),
    // Plan 40B, board removal: boards that menu_board_archive can restore.
    archivedBoards: archivedBoards,
    sections: menu.sections.map((section) => ({
      sectionId: section.id,
      title: section.title,
    })),
    items: [
      ...menu.items.map((item) => {
        const entry = live.get(item.id);
        return {
          itemId: item.id,
          name: item.displayName,
          sectionId: item.placement.sectionId,
          onPublishedMenu: entry !== undefined,
          price: entry?.price ?? null,
          wasPrice: entry?.compareAtPrice ?? null,
          availability: entry?.availability ?? null,
        };
      }),
      // Plan 40B phase 5: the published menu can hold items that the menu
      // draft does not, for example a menu that a shop set up through the
      // Commerce API. Their itemId is the menu entry, so that a price
      // proposal works with no board and no draft.
      ...(published?.names ?? [])
        .filter(
          (name) => !menu.items.some((item) => item.id === name.menuEntryId),
        )
        .map((name) => {
          const entry = live.get(name.menuEntryId);
          return {
            itemId: name.menuEntryId,
            name: name.name,
            sectionId: null,
            publishedSection: name.sectionName,
            onPublishedMenu: true,
            price: entry?.price ?? null,
            wasPrice: entry?.compareAtPrice ?? null,
            availability: entry?.availability ?? null,
          };
        }),
    ],
    // Plan 40B, the image element: the shop's images that add_image can
    // place on a free canvas, by mediaId.
    images: images ?? [],
    pricesVerified: facts !== null,
    observedAt: facts?.observedAt ?? Date.now(),
  };
}

/**
 * An agent's change of one board's draft (Plan 40B phase 4). It passes the
 * check of a person who can edit, and the exit check for content that goes
 * into a shared draft. It has no commerce effect: a person publishes the
 * board, and a price is an approved action.
 */
export async function editMenuBoardForEmbeddedHarness(
  context: SessionToolContext,
  request: Readonly<{ boardId: string; edit: MenuBoardEdit }>,
  operationId: string,
  boundary: CatalogExecutionContext,
): Promise<ToolEffect<MenuBoardEditResult | StoredAccessEnded>> {
  const { env, execution } = context;
  // An image comes from the shop's library: the person sees the same list
  // in the board editor's Images panel.
  if (request.edit.kind === "add_image") {
    const mediaId = request.edit.mediaId;
    const images = await readCafeImages(env, execution.scope.organisationId);
    if (images === null)
      throw new Error("The shop's images could not be read. Try again later.");
    if (!images.some((image) => image.mediaId === mediaId))
      throw new MenuBoardRequestError(
        "That image is not in the shop's library. Call menu_board_read and use a mediaId from its images.",
      );
  }
  return menuBoardDraftEffect(
    context,
    request.boardId,
    operationId,
    boundary,
    (organisation, change) =>
      organisation.editMenuBoard({ ...change, edit: request.edit }),
  );
}

/**
 * Plan 103 D10: an agent's translations of one board's text props, as one
 * change with the same checks as a board edit. It returns each text of the
 * board with its translations and their states.
 */
export async function translateMenuBoardForEmbeddedHarness(
  context: SessionToolContext,
  request: Readonly<{
    boardId: string;
    translations: readonly MenuBoardTranslationWrite[];
  }>,
  operationId: string,
  boundary: CatalogExecutionContext,
): Promise<ToolEffect<unknown>> {
  return menuBoardDraftEffect(
    context,
    request.boardId,
    operationId,
    boundary,
    async (organisation, change) => {
      const result = await organisation.translateMenuBoard({
        ...change,
        translations: request.translations,
      });
      return result.ok
        ? {
            ok: true as const,
            value: {
              boardId: result.value.boardId,
              documentRevision: result.value.documentRevision,
              texts: menuBoardTexts(result.value.board, result.value.languages),
            },
          }
        : result;
    },
  );
}

/** What the Organisation Actor needs to admit an agent's board change. */
type MenuBoardAgentChange = Omit<MenuBoardAgentTranslation, "translations"> &
  Readonly<{ organisationId: OrganisationId }>;

/** An agent's change of one board's draft (Plan 40B phase 4). */
function menuBoardDraftEffect<Value>(
  context: SessionToolContext,
  boardId: string,
  operationId: string,
  boundary: CatalogExecutionContext,
  apply: (
    organisation: OrganisationActor,
    change: MenuBoardAgentChange,
  ) => Promise<Result<Value, Readonly<{ code: string; current?: string }>>>,
): Promise<ToolEffect<Value | StoredAccessEnded>> {
  const { storage, execution, lease, assignment } = context;
  const deadlineAt = collaborationEditDeadline(
    storage,
    lease,
    boundary,
    Date.now(),
  );
  return sharedMenuEffect(
    context,
    { draft: "Menu board", resourceScope: `menu-board:${boardId}` },
    async (organisation, member) => {
      const result = await apply(organisation, {
        agent: await resolveCanvasCollaborationAgent(
          execution.scope,
          assignment,
        ),
        execution: sessionTurnExecution(lease),
        organisationId: execution.scope.organisationId,
        boardId,
        operationId: turnOperationId(lease, operationId),
        userId: member.userId,
        deadlineAt,
      });
      return result.ok ? result.value : menuBoardRefusal(result.error);
    },
  );
}

/** What the agent reads when the board refuses its change. */
function menuBoardRefusal(
  error: Readonly<{ code: string; current?: string }>,
): StoredAccessEnded {
  switch (error.code) {
    case "menu_board_missing":
      throw new MenuBoardRequestError(
        "That board does not exist. Call menu_board_read with boardId null to list the boards.",
      );
    case "menu_board_element_missing":
      throw new MenuBoardRequestError(
        "That element is not on the board now. Read the board again before you choose a new edit.",
      );
    case "menu_board_text_changed":
      throw new MenuBoardRequestError(
        `Someone changed that text since your read. It is now ${JSON.stringify(error.current ?? "")}. Read the board again and check with the person before you change it.`,
      );
    case "menu_board_edit_invalid":
      throw new MenuBoardRequestError(
        "The board cannot take that edit: check the element kind, the prop, the frame of the layout, the item and the text length (280 characters).",
      );
    case "menu_board_language_missing":
      throw new MenuBoardRequestError(
        "That language is not one of the menu's translation languages. menu_draft_read lists them; a person adds a language in Menu items.",
      );
    case "menu_board_comment_missing":
      throw new MenuBoardRequestError(
        "That comment is not on the board now. Call menu_board_read for the board's comment threads.",
      );
    case "menu_board_comment_limit":
      throw new MenuBoardRequestError(
        "This board has 300 comments. Ask a person to delete old ones before you add another.",
      );
    case "menu_board_comment_invalid":
      throw new MenuBoardRequestError(
        "A comment needs 1 to 1000 characters of text.",
      );
    case "menu_board_version_missing":
      throw new MenuBoardRequestError(
        "That version is not in the board's history. Call menu_board_read for the board's versions.",
      );
    case "menu_board_version_invalid":
      throw new MenuBoardRequestError(
        "A version name needs 1 to 80 characters.",
      );
    case "stored_access_ended":
      return storedAccessEnded("menu board");
    default:
      throw new Error(`Menu board edit failed: ${error.code}`);
  }
}

/**
 * An agent's new board (Plan 40B, the start screen): a layout's template, a
 * blank free canvas or a designed menu. It passes the same checks as an
 * agent's board edit: the person can edit menu boards, and the chat's
 * content may enter a shared draft. It has no commerce effect: a person
 * publishes the board.
 */
export async function createMenuBoardForEmbeddedHarness(
  context: SessionToolContext,
  request: MenuBoardCreateRequest,
  _operationId: string,
  _boundary: CatalogExecutionContext,
): Promise<ToolEffect<unknown>> {
  return sharedMenuEffect(
    context,
    { draft: "Menu board", resourceScope: "menu-board:new" },
    async (organisation, member) => {
      const created = await organisation.menuBoardCommand({
        organisationId: context.execution.scope.organisationId,
        command: {
          kind: "create_board",
          title: request.title,
          layout: request.layout,
          start: request.start,
          userId: member.userId,
        },
      });
      if (created.ok) return { board: created.value };
      if (created.error.code === "menu_board_limit")
        throw new MenuBoardRequestError(
          "This shop has 12 boards. Ask a person to remove one before you make another.",
        );
      throw new Error(`Menu board create failed: ${created.error.code}`);
    },
  );
}

/**
 * An agent archives a board that no screen shows, or restores an archived
 * board (Plan 40B, board removal), as an owner or admin does from the
 * board gallery. The person who asked must be an owner or admin. An archive
 * deletes nothing, so a restore undoes it.
 */
export async function archiveMenuBoardForEmbeddedHarness(
  context: SessionToolContext,
  request: MenuBoardArchiveRequest,
  _operationId: string,
  _boundary: CatalogExecutionContext,
): Promise<unknown> {
  const { env, storage, execution, lease } = context;
  const organisationId = execution.scope.organisationId;
  await requireLiveMenuDraftAuthority(execution, storage, lease);
  const member = await collaborationMember(
    execution.scope.database,
    organisationId,
    lease,
    "edit",
  );
  if (member.role !== "owner" && member.role !== "admin")
    throw new MenuBoardRequestError(
      "Only an owner or admin can archive or restore a board. Tell the person to ask one.",
    );
  const active = preflightHarnessTurnLease(storage, lease, Date.now());
  if (!active.ok) {
    throw new Error(
      `Menu board archive authority expired: ${active.error.code}`,
    );
  }
  const organisation =
    await requireActiveOrganisationActorAtPlacement<MenuBoardOrganisationActor>(
      {
        env,
        organisationId,
        placement: execution.scope.placement,
        now: Date.now(),
      },
    );
  await requireSessionExecution(execution, lease);
  const changed = await organisation.menuBoardCommand({
    organisationId,
    command: {
      kind: "set_board_archived",
      boardId: request.boardId,
      archived: request.archived,
      userId: member.userId,
    },
  });
  if (!changed.ok) {
    switch (changed.error.code) {
      case "menu_board_missing":
        throw new MenuBoardRequestError(
          "That board does not exist. Call menu_board_read with boardId null: it lists the boards and the archived boards.",
        );
      case "menu_board_on_screen":
        throw new MenuBoardRequestError(
          "A screen shows this board. Ask the person to show another board on that screen, or to end its pairing, before you archive it.",
        );
      case "menu_board_limit":
        throw new MenuBoardRequestError(
          "This shop has 12 boards. Ask a person to archive one before you restore another.",
        );
      default:
        throw new Error(`Menu board archive failed: ${changed.error.code}`);
    }
  }
  await requireSessionExecution(execution, lease);
  return changed.value;
}

export async function requireLiveMenuDraftAuthority(
  execution: SessionExecutionAdmission,
  storage: DurableObjectStorage,
  lease: HarnessTurnLease,
): Promise<void> {
  await requireSessionExecution(execution, lease);
  const organisationId = execution.scope.organisationId;
  switch (lease.requestAuthority.kind) {
    case "control":
    case "direct_conversation":
    case "shared_conversation":
      break;
    case "workflow":
    case "agent_mailbox":
    case "whatsapp_support":
      throw new Error("Menu draft read requires a current organisation member");
    default:
      return assertNever(lease.requestAuthority);
  }
  const current = await readPersistedSessionTurnFlowBinding(storage.sql, {
    organisationId,
    sessionId: lease.session.sessionId,
    turnId: lease.turn.turnId,
  });
  if (
    !current.ok ||
    current.value === null ||
    current.value.authorityPartitionDigest !== lease.authorityPartitionDigest
  ) {
    throw new Error("Menu draft information-flow authority unavailable");
  }
  await requireSessionExecution(execution, lease);
}
