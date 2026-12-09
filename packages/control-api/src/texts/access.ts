import { defineServerTexts } from "@kiji-kinetics/std/language";

import { CAPABILITY_TEXTS } from "./capabilities.ts";

/**
 * The words of the Access page that the server words (Plan 101): the names of
 * the people, roles and conversations that hold a grant, where a grant came
 * from, the choices of a grant dialog, and the reason and the next step of a
 * decision. The server sends the English text (`ACCESS_TEXTS.text`), and the
 * Access page shows the text of the person's language (`ACCESS_TEXTS.in`). A
 * name of a capability is in `CAPABILITY_TEXTS`, which also gives the name in
 * a label of this list such as "Gmail · Read a connected mailbox".
 */
export const ACCESS_TEXTS = defineServerTexts(
  {
    // Who holds a grant.
    Owners: "オーナー",
    Admins: "管理者",
    Operators: "オペレーター",
    Viewers: "閲覧者",
    "Unavailable member": "利用できないメンバー",
    "Slack conversation": "Slack の会話",
    Automation: "自動化",
    "Agent mailbox": "エージェントのメールボックス",
    "WhatsApp support": "WhatsApp サポート",
    "Case participants": "ケースの参加者",
    "Project members": "プロジェクトのメンバー",
    "Chat participants": "チャットの参加者",
    "Workspace role": "ワークスペースのロール",
    "Workspace member": "ワークスペースのメンバー",
    Workflow: "ワークフロー",
    Conversation: "会話",
    "this Slack channel": "この Slack チャンネル",
    // A connected account's name, then a noun above or a capability's name.
    "{account} · {name}": "{account} · {name}",
    "Unavailable slack conversation": "利用できない Slack の会話",
    "Unavailable agent mailbox": "利用できないエージェントのメールボックス",
    "Unavailable whatsapp support": "利用できない WhatsApp サポート",

    // Where a grant came from.
    "Former operator": "以前の担当者",
    "Recommended default": "推奨の初期設定",
    "Integration setup": "連携の設定",
    "Imported setting": "取り込んだ設定",

    // The choices of a grant dialog.
    "Slack message drafts": "Slack のメッセージの下書き",
    "Connected channels · a person sends each message":
      "接続したチャネル · 各メッセージは人が送信",
    "Operational email proposals": "業務メールの提案",
    "Approval required before sending": "送信前に承認が必要",
    // The SQL of `access-control-options.ts` words these, so the server
    // cannot mark them: keep them the same as there.
    "Owner role": "オーナーのロール",
    "Admin role": "管理者のロール",
    "Operator role": "オペレーターのロール",
    "Viewer role": "閲覧者のロール",
    "Current Case {id}": "現在のケース {id}",
    "Current Case · {lifecycle}": "現在のケース · {lifecycle}",

    // The reason of a decision.
    "This capability requires approval.": "この権限には承認が必要です。",
    "Reading this source requires approval.":
      "このデータ元を読むには承認が必要です。",
    "This effect requires a current approval.":
      "この操作には、有効な承認が必要です。",
    "Access grants could not be evaluated.":
      "アクセスの付与を評価できませんでした。",
    "Access grants are unavailable.": "アクセスの付与を利用できません。",
    "The selected subject has no current grant for this source.":
      "選んだ対象には、このデータ元への有効な付与がありません。",
    "The selected subject has no current grant for this target.":
      "選んだ対象には、この操作先への有効な付与がありません。",
    "The source capability is disabled.": "データ元の権限がオフです。",
    "The capability is disabled.": "権限がオフです。",
    "The source policy does not admit this subject and Case.":
      "データ元のポリシーが、この対象とケースを受け入れていません。",
    "The combined source policy forbids this destination.":
      "データ元を合わせたポリシーが、この送り先を禁止しています。",
    "The combined source policy forbids this effect.":
      "データ元を合わせたポリシーが、この操作を禁止しています。",
    "The selected target cannot receive a tool effect.":
      "選んだ操作先は、ツールの操作を受けられません。",
    "The organisation policy could not be read.":
      "組織のポリシーを読み込めませんでした。",
    "The capability and target do not match.": "権限と操作先が合いません。",
    "The selected subject is no longer active.":
      "選んだ対象は、もう有効ではありません。",
    "Current subject authority is unavailable.":
      "現在の対象の権限を確認できません。",
    "The selected subject authority is unavailable.":
      "選んだ対象の権限を確認できません。",
    "The subject directory is too large to resolve safely.":
      "対象の一覧が大きすぎるため、安全に確認できません。",
    "The subject reference is invalid.": "対象の参照が無効です。",
    "The subject reference is stale or unavailable.":
      "対象の参照が古いか、利用できません。",
    "The subject directory is unavailable.": "対象の一覧を利用できません。",
    "Conversation authority is unavailable.": "会話の権限を確認できません。",
    "Membership state is unavailable.": "メンバー資格の状態を確認できません。",
    "The selected member is no longer active.":
      "選んだメンバーは、もう有効ではありません。",
    "No active member represents this subject.":
      "この対象に当たる有効なメンバーがいません。",
    "The destination is not a conversation.": "送り先が会話ではありません。",
    "The destination is not a workflow.":
      "送り先がワークフローではありません。",
    "The destination cannot receive this delivery.":
      "この送り先には届けられません。",
    "The target reference is stale or unavailable.":
      "操作先の参照が古いか、利用できません。",
    "The source reference is stale or unavailable.":
      "データ元の参照が古いか、利用できません。",
    "The commerce source is unavailable.": "販売のデータ元を利用できません。",
    "Source policies could not be combined.":
      "データ元のポリシーを合わせられませんでした。",
    "Capability policy is unavailable.": "権限のポリシーを利用できません。",
    "Current Cases are unavailable.": "現在のケースを利用できません。",
    "The Case reference is stale.": "ケースの参照が古くなっています。",
    "The source connection is unavailable.": "データ元の接続を利用できません。",
    "A source grant is no longer current.":
      "データ元の付与が、もう有効ではありません。",
    "The current source policy is unavailable.":
      "現在のデータ元のポリシーを利用できません。",
    "The selected resource is unavailable.": "選んだリソースを利用できません。",
    "The target credential is unavailable.":
      "操作先の認証情報を利用できません。",

    // The next step of a decision.
    "Refresh and try again.": "更新して、もう一度お試しください。",
    "Retry the check.": "もう一度確認してください。",
    "Grant access to this exact source.":
      "このデータ元そのものにアクセスを付与してください。",
    "Enable the capability before reading this source.":
      "このデータ元を読む前に、権限をオンにしてください。",
    "Enable the capability before using this grant.":
      "この付与を使う前に、権限をオンにしてください。",
    "Enable the source capability.": "データ元の権限をオンにしてください。",
    "Choose an admitted Case or update the source grant.":
      "受け入れられたケースを選ぶか、データ元の付与を更新してください。",
    "Choose a permitted destination or change the source grants.":
      "許可された送り先を選ぶか、データ元の付与を変更してください。",
    "Choose a permitted target or change the source grants.":
      "許可された操作先を選ぶか、データ元の付与を変更してください。",
    "Choose an effect-capable target.":
      "ツールの操作を受けられる操作先を選んでください。",
    "Choose a compatible target.": "合う操作先を選んでください。",
    "Create an exact grant for this subject and target.":
      "この対象と操作先だけの付与を作成してください。",
    "Choose a current subject.": "現在の対象を選んでください。",
    "Use a narrower subject search.": "対象の検索を絞り込んでください。",
    "Choose the subject again.": "対象をもう一度選んでください。",
    "Choose a current conversation.": "現在の会話を選んでください。",
    "Choose a current member.": "現在のメンバーを選んでください。",
    "Choose a current member or role.":
      "現在のメンバーまたはロールを選んでください。",
    "Choose a conversation destination.": "送り先に会話を選んでください。",
    "Choose a workflow destination.": "送り先にワークフローを選んでください。",
    "Choose a conversation or workflow.":
      "会話またはワークフローを選んでください。",
    "Choose a current target.": "現在の操作先を選んでください。",
    "Choose a current source.": "現在のデータ元を選んでください。",
    "Reconnect the commerce system.": "販売システムを再接続してください。",
    "Choose a current capability.": "現在の権限を選んでください。",
    "Refresh the Case and try again.":
      "ケースを更新して、もう一度お試しください。",
    "Reconnect the source account.":
      "データ元のアカウントを再接続してください。",
    "Refresh or replace the source grant.":
      "データ元の付与を更新するか、置き換えてください。",
    "Reconnect or choose a current resource.":
      "再接続するか、現在のリソースを選んでください。",
    "Reconnect the target account.": "操作先のアカウントを再接続してください。",
  },
  [CAPABILITY_TEXTS],
);
