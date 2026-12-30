import { defineMessages, type Language } from "@kiji-kinetics/std/language";

type MemberRole = "owner" | "admin" | "operator" | "viewer";

const ROLE_NAMES = defineMessages({
  en: {
    owner: "Owner",
    admin: "Admin",
    operator: "Operator",
    viewer: "Viewer",
  } satisfies Record<MemberRole, string>,
  ja: {
    owner: "オーナー",
    admin: "管理者",
    operator: "オペレーター",
    viewer: "閲覧者",
  },
});

export function roleName(role: MemberRole, language: Language): string {
  return ROLE_NAMES[language][role];
}
