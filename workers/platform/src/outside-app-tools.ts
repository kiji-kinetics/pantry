import { outsideAppTools } from "@kiji-kinetics/surface-outside-apps/server/mcp/tools";
import { PAGE_CONTENTS } from "./page-contents";
import { READ_REGISTRY } from "./reads";

/** The tools of the outside AI apps, from the reads of all areas (MCP-01). */
export const OUTSIDE_APP_TOOLS = outsideAppTools(READ_REGISTRY, PAGE_CONTENTS);
