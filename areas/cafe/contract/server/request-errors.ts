import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";

export class MenuDraftRequestError extends ToolRequestError {}

export class MenuBoardRequestError extends MenuDraftRequestError {}
