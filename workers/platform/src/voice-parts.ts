import { booksCards } from "@kiji-kinetics/area-books/server/waiting-cards";
import { brainCards } from "@kiji-kinetics/area-brain/server/waiting-cards";
import { commerceCards } from "@kiji-kinetics/area-commerce/server/control/waiting-cards";
import { inboxCards } from "@kiji-kinetics/area-inbox/server/control/waiting-cards";
import { kitchenCards } from "@kiji-kinetics/area-kitchen/server/bakes/waiting-cards";
import { conversationCards } from "@kiji-kinetics/conversation/control/waiting-cards";
import type { VoiceParts } from "@kiji-kinetics/surface-voice/server/turn";

import { OPERATION_REGISTRY } from "./operations";
import { READ_REGISTRY } from "./reads";

export const VOICE_PARTS: VoiceParts = {
  operations: OPERATION_REGISTRY,
  reads: READ_REGISTRY,
  cards: [
    ...conversationCards,
    ...inboxCards,
    ...commerceCards,
    ...kitchenCards,
    ...booksCards,
    ...brainCards,
  ],
};
