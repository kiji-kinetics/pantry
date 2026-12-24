import type { GlobalQuerySource } from "@kiji-kinetics/tenancy/data/query-source";
import type { ActiveControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import type { UserId } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  authenticateControlMutation,
  authenticateControlRead,
} from "./authorization";
import { controlError } from "./http";

/** A person of Kiji who helps shops. Only a `support_admin` changes one. */
type ControlSupportRole =
  | { readonly kind: "support_agent"; readonly userId: UserId }
  | { readonly kind: "support_admin"; readonly userId: UserId };

export async function resolveControlSupportRole(input: {
  readonly db: GlobalQuerySource;
  readonly userId: UserId;
}): Promise<ControlSupportRole | null> {
  const row = await input.db
    .prepare(
      `SELECT role FROM control_support_role
     WHERE user_id = ? AND revoked_at IS NULL`,
    )
    .bind(input.userId)
    .first<{ readonly role: unknown }>();
  return row?.role === "support_agent" || row?.role === "support_admin"
    ? { kind: row.role, userId: input.userId }
    : null;
}

/** The check of an operator route that only a `support_admin` may use. */
export async function authorizeSupportAdmin(
  request: Request,
  env: Env,
  mutation: boolean,
): Promise<
  | {
      readonly ok: true;
      readonly userId: ActiveControlSession["userId"];
    }
  | { readonly ok: false; readonly response: Response }
> {
  const authenticated = mutation
    ? await authenticateControlMutation(request, env)
    : await authenticateControlRead(request, env);
  if (!authenticated.ok) return authenticated;

  const role = await resolveControlSupportRole({
    db: env.DB,
    userId: authenticated.value.session.userId,
  });
  return role?.kind === "support_admin"
    ? { ok: true, userId: role.userId }
    : { ok: false, response: controlError("support_admin_role_required", 403) };
}
