import type { RequestableEntityTypeRead } from "@kiji-kinetics/authority/authorization/requestable-capabilities";

export class ToolRequestError extends Error {
  constructor(
    message: string,
    readonly requestableRead:
      | RequestableEntityTypeRead
      | readonly RequestableEntityTypeRead[]
      | null = null,
  ) {
    super(message);
  }
}

export class ProposalArgumentError extends ToolRequestError {}

export class ExitApprovalRequestedError extends ToolRequestError {}

export class StaffPageRequestError extends ToolRequestError {}
