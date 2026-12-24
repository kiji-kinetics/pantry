import { scheduleRunEvents } from "@kiji-kinetics/area-brain/server/reads/activity-events";
import {
  failedPaymentEvents,
  shopChanges,
} from "@kiji-kinetics/area-commerce/server/reads/activity-events";
import { deviceAlarmEvents } from "@kiji-kinetics/area-devices/server/reads/activity-events";
import type { SessionOwnToolServices } from "@kiji-kinetics/tool-handlers/actors/session/own-tool-services";
import type { SessionToolWiring } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import {
  presentConfigurationCommand,
  previewCode,
} from "@kiji-kinetics/surface-slack/server/configuration-presentation";
import { KITCHEN_PAGE_EFFECTS } from "@kiji-kinetics/area-kitchen/server/agent-tools/bakery/page-effects";
import { channelToolServices } from "@kiji-kinetics/area-inbox/server/agent-tools/channels/turn-services";
import {
  bindAllowanceReference,
  commerceToolServices,
} from "@kiji-kinetics/area-commerce/server/agent-tools/commerce/turn-services";
import { deviceToolServices } from "@kiji-kinetics/area-devices/server/agent-tools/devices/turn-services";
import { createMenuBoardDraftPreview } from "@kiji-kinetics/area-cafe/server/agent-tools/drafts/board-draft-preview";
import { menuToolServices } from "@kiji-kinetics/area-cafe/server/agent-tools/drafts/turn-services";
import { integrationToolServices } from "@kiji-kinetics/area-integrations/server/agent-tools/integrations/turn-services";
import { jevToolServices } from "@kiji-kinetics/area-integrations/server/agent-tools/jev/turn-services";
import { hoursToolServices } from "@kiji-kinetics/area-cafe/server/agent-tools/hours/turn-services";
import { rosterToolServices } from "@kiji-kinetics/area-cafe/server/agent-tools/roster/turn-services";
import { booksToolServices } from "@kiji-kinetics/area-books/server/agent-tools/books/turn-services";
import {
  kitchenToolServices,
  pageViewCommandExecutor,
} from "@kiji-kinetics/area-kitchen/server/agent-tools/kitchen/turn-services";
import { stageConfigurationDraft } from "@kiji-kinetics/area-organisation/server/agent-tools/organisation/configuration-draft";
import { billingToolServices } from "@kiji-kinetics/area-billing/server/agent-tools/billing/turn-services";
import { organisationToolServices } from "@kiji-kinetics/area-organisation/server/agent-tools/organisation/turn-services";
import { TOOL_REGISTRY, toolPermission, type ToolServices } from "./registry";
import { slackThreadSideCase } from "@kiji-kinetics/surface-slack/server/side-cases";
import { sessionConversation } from "@kiji-kinetics/conversation/chat/session-conversation";
import { proposeSlackSideCaseForHarness } from "@kiji-kinetics/surface-slack/server/agent-tools/slack/side-case-proposal";
import { proposeMemoryFromInstruction } from "@kiji-kinetics/area-brain/server/memory/access";
import { slackToolServices } from "@kiji-kinetics/surface-slack/server/agent-tools/slack/turn-services";
import { sessionOwnToolServices } from "@kiji-kinetics/tool-handlers/actors/session/own-tool-services";
import {
  requestPermissionForHarness,
  turnMayRequestPermission,
} from "@kiji-kinetics/tool-handlers/actors/harness-follow-up";
import {
  settleToolEffect,
  type ToolEffect,
} from "@kiji-kinetics/tool-handlers/agent-tools/session-support";
import {
  readForEmbeddedHarness,
  readPageForEmbeddedHarness,
} from "@kiji-kinetics/tool-handlers/agent-tools/reads";
import { readActivityForEmbeddedHarness } from "@kiji-kinetics/tool-handlers/agent-tools/activity";
import {
  stopEventWatchForEmbeddedHarness,
  watchEventForEmbeddedHarness,
} from "@kiji-kinetics/tool-handlers/agent-tools/event-watches";
import {
  readDevice,
  readGateway,
} from "@kiji-kinetics/area-devices/server/store";
import { readSimulationJob } from "@kiji-kinetics/area-kitchen/server/simulation/jobs";
import { runOperationForEmbeddedHarness } from "@kiji-kinetics/tool-handlers/agent-tools/operations";
import { OPERATION_REGISTRY } from "../operations";
import { listOperatorDraftsForCase } from "@kiji-kinetics/area-organisation/server/data/operator-configuration-draft";
import { withToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import { PAGE_CONTENTS } from "../page-contents";
import { READ_REGISTRY } from "../reads";

/**
 * The services of the families that an area owns. With the families of the
 * Session it is the whole set, so a tool that the model sees has a handler.
 */
type AreaToolServices = Omit<ToolServices, keyof SessionOwnToolServices>;

/**
 * The Worker gives this value to the Session: the one list of the agent
 * tools, and for each turn the part of each area. Each area builds its own
 * services. This file only joins them, and it gives one area the part of
 * another area that it needs.
 */
export const SESSION_TOOL_WIRING: SessionToolWiring = {
  registry: TOOL_REGISTRY,
  areaServices(turn): AreaToolServices {
    // The Organisation area stages a configuration draft. Commerce gives the
    // price reference of an allowance, and Slack gives the words.
    const stage = stageConfigurationDraft.bind(null, turn, {
      bindReference: bindAllowanceReference.bind(null, turn),
      present: presentConfigurationCommand,
      previewCode,
    });
    const commerce = commerceToolServices(turn, stage);
    // One executor runs the view commands of each page (Plan 87): Costs &
    // margins, the Pastry Bench, Café › Register and the Portal navigation.
    const executePageViewCommand = pageViewCommandExecutor(turn);
    return {
      integrations: integrationToolServices(turn, commerce.costs),
      channels: channelToolServices(turn),
      commerce: commerce.commerce,
      cafe: {
        ...commerce.orderQueue,
        executeRegisterViewCommand: executePageViewCommand,
      },
      slack: slackToolServices(turn),
      portal: { executePortalNavigation: executePageViewCommand },
      kitchen: kitchenToolServices(
        turn,
        stage,
        executePageViewCommand,
        commerce.costs,
      ),
      devices: deviceToolServices(turn, stage),
      jev: jevToolServices(turn, stage),
      hours: hoursToolServices(turn),
      roster: rosterToolServices(turn),
      books: booksToolServices(turn, stage),
      organisation: organisationToolServices(turn),
      billing: billingToolServices(turn),
      menu: {
        ...menuToolServices(turn),
        proposeMenuPrice: commerce.proposeMenuPrice,
      },
      // The reads of the pages, through the one read gate (FND-12).
      reads: {
        runRead: withToolContext(turn)(
          readForEmbeddedHarness.bind(null, READ_REGISTRY),
        ),
        readPage: withToolContext(turn)(
          readPageForEmbeddedHarness.bind(null, {
            pages: PAGE_CONTENTS,
            permissionOf: toolPermission,
          }),
        ),
      },
      // The activity, with the state of the card drafts that the
      // Organisation area holds.
      activity: {
        readActivity: withToolContext(turn)(
          readActivityForEmbeddedHarness.bind(
            null,
            {
              cardDrafts: listOperatorDraftsForCase,
              events: [
                shopChanges,
                failedPaymentEvents,
                deviceAlarmEvents,
                scheduleRunEvents,
              ],
            },
            OPERATION_REGISTRY,
          ),
        ),
      },
      // The events that wake a chat. An area says if a record is there.
      watches: {
        watchEvent: withToolContext(turn)(
          watchEventForEmbeddedHarness.bind(null, {
            device: async ({ database, organisationId }, id) =>
              (await readDevice(database, organisationId, id)) !== null ||
              (await readGateway(database, organisationId, id)) !== null,
            physics_job: async ({ database, organisationId }, id) =>
              (await readSimulationJob(database, organisationId, id)) !== null,
          }),
        ),
        stopEventWatch: withToolContext(turn)(stopEventWatchForEmbeddedHarness),
      },
      // The gate of every operation (FND-12).
      operations: {
        runOperation: (operationId, input, call) =>
          runOperationForEmbeddedHarness(
            OPERATION_REGISTRY,
            turn,
            operationId,
            input,
            call,
          ),
      },
    };
  },
  proposeMemory: proposeMemoryFromInstruction,
  ownServices: sessionOwnToolServices,
  // An effect of a registered tool is a `ToolEffect`: its family defined it.
  settleEffect: (context, effect) =>
    settleToolEffect(context, effect as ToolEffect),
  mayRequestPermission: turnMayRequestPermission,
  requestPermission: requestPermissionForHarness,
  pageEffects: KITCHEN_PAGE_EFFECTS,
  slackThreadSideCase: { propose: proposeSlackSideCaseForHarness },
  conversation: sessionConversation(slackThreadSideCase),
  // Plan 40B phase 7: a board edit shows on the board while the model writes
  // it.
  argumentObserver: createMenuBoardDraftPreview,
};
