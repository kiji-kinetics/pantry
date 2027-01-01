import {
  readLogoDigest,
  removeLogo,
  type LogoSubject,
} from "@kiji-kinetics/agent/data/organisation-logos";
import { listOrganisationWorkspaces } from "@kiji-kinetics/agent/data/organisation-workspace";
import type { Env } from "@kiji-kinetics/kernel/env";
import { parseWorkspaceId } from "@kiji-kinetics/kernel/ids";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationRefusal,
  type OperationRun,
} from "@kiji-kinetics/operations/operation";
import { assertNever } from "@kiji-kinetics/std";
import { orNull } from "@kiji-kinetics/operations/read";
import { readOrganisationState } from "@kiji-kinetics/tenancy/data/organisation-lifecycle";
import { Type } from "typebox";
import { ORGANISATION_STEP } from "./organisation-step";

const REFUSALS = {
  logo_subject_not_found: {
    status: 404,
    words: {
      en: "This workspace is not in the shop now. Nothing changed.",
      ja: "このワークスペースは見つかりません。変更していません。",
    },
  },
  logo_changed: {
    status: 409,
    words: {
      en: "Another person changed this logo first. Load the page again. Nothing changed.",
      ja: "他の人が先にロゴを変更しました。ページを再読み込みしてください。変更していません。",
    },
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type Refusal = keyof typeof REFUSALS;
type LogoContext = Pick<OperationCardContext<Env>, "env" | "scope">;
type Removed = Readonly<{ changed: boolean }>;

async function subjectName(
  { scope }: LogoContext,
  workspaceId: string | null,
): Promise<string | undefined> {
  if (workspaceId === null) return (await readOrganisationState(scope))?.name;
  const workspaces = await listOrganisationWorkspaces(
    scope.database,
    scope.organisationId,
  );
  return workspaces.find(({ id }) => id === workspaceId)?.name;
}

function logoStore({ env, scope }: LogoContext, workspaceId: string | null) {
  const store = {
    db: scope.database,
    archive: env.ARCHIVE,
    organisationId: scope.organisationId,
  };
  const at = (subject: LogoSubject) => ({ ...store, subject });
  if (workspaceId === null) return at({ kind: "organisation" });
  const parsed = parseWorkspaceId(workspaceId);
  return parsed.ok
    ? at({ kind: "workspace", workspaceId: parsed.value })
    : null;
}

export const organisationLogoRemove = defineOperation({
  ...ORGANISATION_STEP,
  refusals: REFUSALS,
  id: "organisation_logo.remove",
  title: { en: "Remove a logo", ja: "ロゴを削除" },
  description:
    "Take the logo of the organisation, or of one of its workspaces, away. Its tile then shows its colour and its initials again. organisation_read gives the workspaces. Pantry does not keep the image: to bring the logo back, the person gives the image again. workspaceId null means the organisation. Only the owner can remove a logo.",
  words: {
    en: "remove our logo, delete the logo, take the picture of the shop away, back to the initials",
    ja: "ロゴを外す、ロゴを消す、店の画像を削除する、イニシャルの表示に戻す",
  },
  authority: { ...ORGANISATION_STEP.authority, role: "owner" },
  level: 2,
  input: Type.Object(
    {
      workspaceId: orNull(
        Type.String({ pattern: "^workspace_[A-Za-z0-9_-]{1,96}$" }),
      ),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    { changed: Type.Boolean() },
    { additionalProperties: false },
  ),
  undo: { kind: "final" },
  card: async (
    context: OperationCardContext<Env>,
    { workspaceId },
  ): Promise<OperationCard<Refusal, Removed>> => {
    const store = logoStore(context, workspaceId);
    const logo = store === null ? null : await readLogoDigest(store);
    const name = await subjectName(context, workspaceId);
    if (logo === null || !logo.ok || name === undefined)
      return refused("logo_subject_not_found");
    const facts = [
      {
        label: { en: "Logo of", ja: "ロゴの対象" },
        before: null,
        after: name,
        written: true,
      },
    ] as const;
    return logo.value === null
      ? { kind: "unchanged", facts, outcome: { changed: false } }
      : { kind: "card", facts };
  },
  say: {
    en: ({ changed }) =>
      changed ? "The logo is removed." : "There was no logo.",
    ja: ({ changed }) =>
      changed ? "ロゴを削除しました。" : "ロゴは設定されていません。",
  },
  run: async (
    context: OperationContext<Env>,
    { workspaceId },
  ): Promise<OperationRun<Removed, Refusal>> => {
    const store = logoStore(context, workspaceId);
    if (store === null) return refused("logo_subject_not_found");
    const removed = await removeLogo(store);
    if (removed.ok)
      return { kind: "done", outcome: { changed: removed.value.removed } };
    switch (removed.error.code) {
      case "logo_subject_not_found":
      case "logo_not_found":
        return refused("logo_subject_not_found");
      case "logo_changed":
        return refused("logo_changed");
      default:
        return assertNever(removed.error);
    }
  },
});
