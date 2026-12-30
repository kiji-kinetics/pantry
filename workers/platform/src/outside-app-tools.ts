import { outsideAppTools } from "@kiji-kinetics/surface-outside-apps/server/mcp/tools";
import { PAGE_CONTENTS } from "./page-contents";
import { READ_REGISTRY } from "./reads";

export const OUTSIDE_APP_TOOLS = outsideAppTools(READ_REGISTRY, PAGE_CONTENTS);
