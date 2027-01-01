import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { isConversationId } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import {
  updateConversationDraft,
  advanceConversationRead,
} from "@kiji-kinetics/conversation/chat/store";
import {
  chatCapacityError,
  chatError,
  chatNotFoundError,
  requestText,
} from "./errors";

export async function handlePortalChatDraft(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  conversationId: string,
): Promise<Response> {
  if (request.method !== "PUT") return controlError("method_not_allowed", 405);
  if (!isConversationId(conversationId))
    return controlError("chat_request_invalid", 422);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "admin",
    true,
  );
  if (!authorized.ok) return authorized.response;
  const body = await readJsonRecord(request);
  if (
    !body.ok ||
    typeof body.value.draft !== "string" ||
    (body.value.expectedUpdatedAt !== null &&
      (typeof body.value.expectedUpdatedAt !== "number" ||
        !Number.isSafeInteger(body.value.expectedUpdatedAt) ||
        body.value.expectedUpdatedAt < 0)) ||
    Object.keys(body.value).some(isUnexpectedDraftField)
  )
    return controlError("chat_request_invalid", 422);
  const execution = await OrganisationExecutionScope.resolve(
    env,
    authorized.organisationId,
  );
  if (!execution.ok) return controlError(execution.error.code, 409);
  const result = await updateConversationDraft(
    execution.value,
    authorized.authenticated.session.userId,
    conversationId,
    body.value.draft,
    body.value.expectedUpdatedAt,
    Date.now(),
  );
  if (!result.ok) return conversationDraftError(result);
  return controlJson({ draft: result });
}

export async function handlePortalChatRead(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  conversationId: string,
): Promise<Response> {
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  if (!isConversationId(conversationId))
    return controlError("chat_request_invalid", 422);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "admin",
    true,
  );
  if (!authorized.ok) return authorized.response;
  const body = await readJsonRecord(request);
  if (
    !body.ok ||
    typeof body.value.sequence !== "number" ||
    !Number.isSafeInteger(body.value.sequence) ||
    body.value.sequence < 0 ||
    Object.keys(body.value).some(isUnexpectedReadField)
  )
    return controlError("chat_request_invalid", 422);
  const execution = await OrganisationExecutionScope.resolve(
    env,
    authorized.organisationId,
  );
  if (!execution.ok) return controlError(execution.error.code, 409);
  const result = await advanceConversationRead(
    execution.value,
    authorized.authenticated.session.userId,
    conversationId,
    body.value.sequence,
  );
  if (!result.ok)
    return chatError(
      result.code,
      requestText(
        "The conversation read state changed. Refresh and try again.",
      ),
      409,
    );
  return controlJson({ read: result });
}

function isUnexpectedDraftField(key: string): boolean {
  return key !== "draft" && key !== "expectedUpdatedAt";
}

function isUnexpectedReadField(key: string): boolean {
  return key !== "sequence";
}

function conversationDraftError(
  result: Exclude<
    Awaited<ReturnType<typeof updateConversationDraft>>,
    { readonly ok: true }
  >,
): Response {
  switch (result.code) {
    case "chat_capacity_reached":
      return chatCapacityError();
    case "chat_not_found":
      return chatNotFoundError();
    case "chat_archived":
      return chatError(
        result.code,
        requestText("Restore this chat before saving a draft."),
        409,
      );
    case "chat_draft_invalid":
      return chatError(
        result.code,
        requestText("Drafts are limited to 8,000 characters."),
        422,
      );
    case "chat_revision_conflict":
      return controlJson(
        {
          ok: false,
          error: result.code,
          draft: result.serverDraft ?? "",
          revision: result.serverRevision ?? 0,
          updatedAt: result.serverUpdatedAt ?? null,
        },
        409,
      );
  }
}
