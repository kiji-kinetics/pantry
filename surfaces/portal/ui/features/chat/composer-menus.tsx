import React from "react";
import { Circle, ShieldCheck } from "lucide-react";
import type { ChatPageData } from "@kiji-kinetics/control-api/portal/chat";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";

const MENU_MESSAGES = defineMessages({
  en: {
    workspaceAccess: "Workspace access",
    accessRules: "Workspace grants and approval rules apply to this chat.",
    manageAccess: "Manage access permissions",
    contextUsage: "Context usage",
    contextEstimate: "Context estimate",
    tokens: (count: string) => `~${count} tokens`,
    estimateNote:
      "Visible conversation and draft. Full model context usage is unavailable.",
  },
  ja: {
    workspaceAccess: "ワークスペースのアクセス",
    accessRules:
      "このチャットには、ワークスペースの権限と承認のルールが適用されます。",
    manageAccess: "アクセス権限を管理",
    contextUsage: "コンテキストの使用量",
    contextEstimate: "コンテキストの見積もり",
    tokens: (count) => `約${count}トークン`,
    estimateNote:
      "表示中の会話と下書きから見積もります。モデルのコンテキスト全体の使用量は表示できません。",
  },
});

/** The composer's access menu: the workspace rules apply to this chat. */
export function WorkspaceAccessMenu(props: {
  readonly accessPath: string;
}): React.ReactNode {
  const text = MENU_MESSAGES[useLanguage()];
  return (
    <details name="composer-menu" className="chat-access-menu">
      <summary aria-label={text.workspaceAccess} title={text.workspaceAccess}>
        <ShieldCheck size={17} aria-hidden="true" />
      </summary>
      <div className="chat-composer-menu">
        <p className="chat-menu-title">{text.workspaceAccess}</p>
        <p>{text.accessRules}</p>
        <a href={props.accessPath}>{text.manageAccess}</a>
      </div>
    </details>
  );
}

/** The composer's context menu: an estimate from the visible text only. */
export function ContextEstimateMenu(props: {
  readonly data: ChatPageData;
  readonly draft: string;
}): React.ReactNode {
  const text = MENU_MESSAGES[useLanguage()];
  return (
    <details name="composer-menu" className="chat-context-menu">
      <summary aria-label={text.contextUsage} title={text.contextUsage}>
        <Circle size={17} aria-hidden="true" />
      </summary>
      <div className="chat-composer-menu">
        <p className="chat-menu-title">{text.contextEstimate}</p>
        <strong>
          {text.tokens(
            estimatedContextTokens(props.data, props.draft).toLocaleString(
              portalLocale(),
            ),
          )}
        </strong>
        <p>{text.estimateNote}</p>
      </div>
    </details>
  );
}

function estimatedContextTokens(data: ChatPageData, draft: string): number {
  let characters = draft.length;
  for (const message of data.conversation?.messages ?? [])
    characters += message.text.length;
  return Math.ceil(characters / 4);
}
