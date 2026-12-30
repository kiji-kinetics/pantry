import { AsyncLocalStorage } from "node:async_hooks";

import type { CommerceMutationActorV1 } from "@kiji-kinetics/commerce-client";

export const commandActor = new AsyncLocalStorage<CommerceMutationActorV1>();
