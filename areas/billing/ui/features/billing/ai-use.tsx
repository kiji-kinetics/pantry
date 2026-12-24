import React from "react";
import type { AiUseView } from "@kiji-kinetics/control-api/portal/ai-use";
import { defineMessages } from "@kiji-kinetics/std/language";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { SegmentedChoice } from "@kiji-kinetics/ui/segmented-choice";
import {
  SettingsCard,
  SettingsFacts,
  SettingsGroup,
  SettingsShares,
  type SettingsFact,
} from "@kiji-kinetics/ui/settings-card";
import { useLatestRead } from "@kiji-kinetics/ui/use-latest-read";
import { readAiUse } from "./api";
import { ReadState } from "./read-state";

const MESSAGES = defineMessages({
  en: {
    title: { organisation: "Kiji AI use", you: "Your Kiji AI use" },
    loading: "Loading the use of Kiji AI…",
    failed: "Pantry could not load the use of Kiji AI.",
    month: "Month",
    thisMonth: "This month",
    lastMonth: "Last month",
    answers: "Answers",
    cost: "Cost",
    charged: "Paid from the balance.",
    price: "Free now. This is what it would cost.",
    noAnswers: "None",
    notCounted: "Answers from your own AI account are not counted here.",
    work: "Work",
    members: "Members",
    projects: "Projects",
    workNames: {
      chat: "Chat",
      slack: "Slack",
      automation: "Automations",
      email: "Email",
      whatsapp: "WhatsApp",
      inbox_assistant: "Inbox assistant",
      receipt: "Receipts",
      agent_test: "Agent tests",
    },
    noMember: {
      member: "Member",
      former_member: "Former members",
      automatic: "Automatic work",
    },
    noProject: {
      project: "Project",
      closed: "Projects that you cannot open",
      none: "No project",
    },
    part: (amount: string, answers: number) =>
      `${amount} · ${String(answers)} ${answers === 1 ? "answer" : "answers"}`,
  },
  ja: {
    title: {
      organisation: "Kiji AI の利用",
      you: "あなたの Kiji AI の利用",
    },
    loading: "Kiji AI の利用を読み込んでいます…",
    failed: "Kiji AI の利用を読み込めませんでした。",
    month: "月",
    thisMonth: "今月",
    lastMonth: "先月",
    answers: "回答",
    cost: "料金",
    charged: "残高から支払われました。",
    price: "現在は無料です。有料の場合の料金を表示しています。",
    noAnswers: "ありません",
    notCounted: "自社の AI アカウントによる回答は、ここには含まれません。",
    work: "仕事",
    members: "メンバー",
    projects: "プロジェクト",
    workNames: {
      chat: "チャット",
      slack: "Slack",
      automation: "自動化",
      email: "メール",
      whatsapp: "WhatsApp",
      inbox_assistant: "受信トレイのアシスタント",
      receipt: "レシート",
      agent_test: "エージェントのテスト",
    },
    noMember: {
      member: "メンバー",
      former_member: "退会したメンバー",
      automatic: "自動の仕事",
    },
    noProject: {
      project: "プロジェクト",
      closed: "開けないプロジェクト",
      none: "プロジェクトなし",
    },
    part: (amount, answers) => `${amount} · ${String(answers)}件`,
  },
});

type AiUseMessages = (typeof MESSAGES)["en"];

/**
 * The use of Kiji AI in a month, by work, member and project (BIL-01). The
 * owner and an admin see the shop, another member sees their own use.
 */
export function AiUse(
  props: Readonly<{ organisationId: string; of: AiUseView["of"] }>,
): React.ReactNode {
  const { organisationId } = props;
  const messages = MESSAGES[useLanguage()];
  const title = messages.title[props.of];
  const [month, setMonth] = React.useState<"this" | "last">("this");
  const { read, retry } = useLatestRead(
    React.useCallback(
      (signal: AbortSignal) => readAiUse(organisationId, month, signal),
      [organisationId, month],
    ),
  );
  return (
    <SettingsGroup title={title}>
      <SettingsCard>
        <SettingsFacts
          label={title}
          rows={[
            {
              label: messages.month,
              value: (
                <SegmentedChoice
                  label={messages.month}
                  size="sm"
                  options={[
                    { value: "this", label: messages.thisMonth },
                    { value: "last", label: messages.lastMonth },
                  ]}
                  value={month}
                  onChange={setMonth}
                />
              ),
            },
            ...(read.kind === "ready" ? monthRows(messages, read.value) : []),
          ]}
        />
        {read.kind === "ready" ? null : (
          <ReadState
            kind={read.kind}
            loading={messages.loading}
            failed={messages.failed}
            retry={retry}
          />
        )}
      </SettingsCard>
    </SettingsGroup>
  );
}

function monthRows(
  messages: AiUseMessages,
  use: AiUseView,
): readonly SettingsFact[] {
  if (use.answers === 0)
    return [
      {
        label: messages.answers,
        value: messages.noAnswers,
        note: messages.notCounted,
      },
    ];
  const row = <
    Part extends Readonly<{
      answers: number;
      amountMinor: number;
      sharePercent: number;
    }>,
  >(
    label: string,
    parts: readonly Part[],
    nameOf: (part: Part) => Readonly<{ id: string; name: string }>,
  ): SettingsFact => ({
    label,
    value: (
      <SettingsShares
        label={label}
        parts={parts.map((part) => ({
          ...nameOf(part),
          percent: part.sharePercent,
          amount: messages.part(
            formatMoneyMinor(part.amountMinor, use.currency),
            part.answers,
          ),
        }))}
      />
    ),
  });
  return [
    {
      label: messages.answers,
      value: use.answers.toLocaleString(portalLocale()),
    },
    {
      label: messages.cost,
      value: formatMoneyMinor(use.amountMinor, use.currency),
      note: messages[use.amounts === "charged" ? "charged" : "price"],
    },
    row(messages.work, use.work.list, ({ work }) => ({
      id: work,
      name: messages.workNames[work],
    })),
    // The use of one member has one member in it.
    ...(use.of === "you"
      ? []
      : [
          row(messages.members, use.members.list, (member) => ({
            id: member.personId ?? member.kind,
            name: member.name ?? messages.noMember[member.kind],
          })),
        ]),
    // With one project, each answer of the list is in it or in no project.
    ...(use.projects.list.filter(({ kind }) => kind !== "none").length < 2
      ? []
      : [
          row(messages.projects, use.projects.list, (project) => ({
            id: project.projectId ?? project.kind,
            name: project.name ?? messages.noProject[project.kind],
          })),
        ]),
  ];
}
