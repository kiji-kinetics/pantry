import type { MenuDraftRead } from "../../actors/menu-draft";
import { MenuDraftRequestError } from "@kiji-kinetics/area-cafe-contract/server/request-errors";
import {
  menuBoardTexts,
  withoutBoardTranslations,
} from "./menu-draft-agent-read";
import { MenuBoardRequestError } from "@kiji-kinetics/area-cafe-contract/server/request-errors";
import { readCafeImages } from "@kiji-kinetics/area-cafe-contract/server/media";
import { PicturedValue } from "@kiji-kinetics/agent-tools/picture-result";
import { screenshotImages } from "../../menu-board-draft-look";
import { takeMenuBoardScreenshot } from "../../menu-board-screenshot";
import type { MenuStockItem } from "@kiji-kinetics/area-cafe-contract/server/menu-options";
import { readMenuStockItems } from "../../menu-option-import";
import { readPublishedCafeMenu } from "../../control/routes/menu-screens";
import type { HarnessTurnLease } from "@kiji-kinetics/contracts";
import { requireActiveOrganisationActorAtPlacement } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import {
  SessionExecutionAdmission,
  requireSessionExecution,
} from "@kiji-kinetics/agent/actors/session-execution-admission";
import type { MenuBoardScreenshotRequest } from "./drafts";
import { readSessionTurnFlowBinding as readPersistedSessionTurnFlowBinding } from "@kiji-kinetics/agent/actors/agent-session-information-flow";
import { assertNever } from "@kiji-kinetics/std";
import {
  MENU_BOARD_LAYOUTS,
  MENU_BOARD_SCREEN_SIZES,
  menuBoardCanvasRects,
  type MenuBoardElement,
  type MenuBoardSnapshot,
} from "@kiji-kinetics/menu-board-crdt/board";
import {
  menuBoardElementPageId,
  menuBoardPagedContent,
  menuBoardPageElements,
} from "@kiji-kinetics/menu-board-crdt/pages";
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

function organisationActor(context: SessionToolContext) {
  return requireActiveOrganisationActorAtPlacement({
    env: context.env,
    organisationId: context.execution.scope.organisationId,
    placement: context.execution.scope.placement,
    now: Date.now(),
  });
}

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
  const page =
    request.pageId === undefined
      ? board.pages[0]
      : board.pages.find((candidate) => candidate.id === request.pageId);
  if (page === undefined)
    throw new MenuBoardRequestError(
      "That page is not a page of the board. Call menu_board_read for its pages.",
    );
  const images = await screenshotImages(
    env,
    execution.scope.organisationId,
    menuBoardPageElements(board.pages, board.elements, page.id),
  );
  const facts = published?.facts ?? null;
  const taken = await takeMenuBoardScreenshot(env, {
    board: {
      title: board.title,
      layout: board.layout,
      style: board.style,
      ...menuBoardPagedContent(board),
    },
    pageId: page.id,
    ...(request.sectionId === undefined
      ? {}
      : { sectionId: request.sectionId }),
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
        board.pages.length < 2
          ? "The picture with this answer shows this draft. A later edit is not in it."
          : "The picture with this answer shows one page of this draft: pageId names it. A later edit is not in it. Give pageId for each other page.",
      ...(board.pages.length < 2
        ? {}
        : { pageId: page.id, pages: board.pages.map(agentPage) }),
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
      pages: board.board.pages.map(agentPage),
      elements: board.board.elements.map(agentElement.bind(null, board.board)),
      unplaced: board.board.unplaced.map(agentElement.bind(null, board.board)),
      texts: menuBoardTexts(board.board, languages),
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
    images: images ?? [],
    pricesVerified: facts !== null,
    observedAt: facts?.observedAt ?? Date.now(),
  };
}

function agentElement(
  board: Pick<MenuBoardSnapshot, "pages">,
  element: MenuBoardElement,
): unknown {
  return withoutBoardTranslations(
    board.pages.length < 2
      ? element
      : { ...element, pageId: menuBoardElementPageId(element) },
  );
}

function agentPage(
  page: Readonly<{ id: string; title: string }>,
): Readonly<{ pageId: string; title: string }> {
  return { pageId: page.id, title: page.title };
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
