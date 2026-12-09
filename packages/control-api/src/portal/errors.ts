import { isRecord } from "@kiji-kinetics/std";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";

export type ControlErrorKind =
  | "organisation_create_invalid"
  | "organisation_owner_unverified"
  | "organisation_limit_reached"
  | "organisation_invitation_not_found"
  | "organisation_invitation_email_mismatch"
  | "organisation_invitation_closed"
  | "organisation_invitation_expired"
  | "goal_execution_busy"
  | "goal_revision_conflict"
  | "goal_usage_pending"
  | "configuration_conflict"
  | "session_ended"
  | "forbidden"
  | "workspace_missing"
  | "commerce_action_missing"
  | "commerce_order_has_prepared_lines"
  | "commerce_system_missing"
  | "production_cursor_stale"
  | "production_plan_chat_private"
  | "commerce_revision_conflict"
  | "inventory_receipt_duplicate"
  | "inventory_receipt_invalid"
  | "inventory_count_shortage"
  | "bakery_run_not_found"
  | "bakery_scenario_stale"
  | "bakery_workflow_stale"
  | "bakery_workflow_human_intervention"
  | "bakery_workflow_proposal_closed"
  | "bakery_scenario_invalid"
  | "bakery_agent_save_approval_invalid"
  | "idempotency_key_conflict"
  | "approval_step_up_required"
  | "default_account_replacement_required"
  | "default_account_replacement_invalid"
  | "credential_already_revoked"
  | "provider_configuration_missing"
  | "provider_attempt_open"
  | "codex_device_authorization_unavailable"
  | "codex_sign_in_address_invalid"
  | "codex_authorization_failed"
  | "codex_plan_usage_not_allowed"
  | "codex_sign_in_unavailable"
  | "agent_mailbox_missing"
  | "agent_mailbox_not_processing"
  | "agent_mailbox_check_failed"
  | "agent_mailbox_unassigned"
  | "agent_mailbox_not_paused"
  | "mailbox_sender_link_invalid"
  | "mailbox_sender_supplier_missing"
  | "mailbox_sender_link_changed"
  | "mailbox_sender_link_conflict"
  | "mailbox_sender_link_unavailable"
  | "email_reply_missing"
  | "email_reply_stale"
  | "email_reply_invalidated"
  | "email_reply_expired"
  | "supplier_payout_read_unavailable"
  | "slack_channel_taken"
  | "slack_channel_connection_inactive"
  | "terminal_collection_unresolved"
  | "terminal_collection_unverifiable"
  | "unknown";

type ControlApiProblem = {
  readonly kind: ControlErrorKind;
  readonly message: string;
  readonly supportReference: string | null;
};

/**
 * The kind of a refused control request and its sentence in the person's
 * language. The server's own words never reach the page: a code that the
 * Portal does not know gets a general sentence.
 */
export function parseControlApiProblem(
  raw: unknown,
  language: Language,
): ControlApiProblem {
  const supportReference =
    isRecord(raw) && typeof raw.support_reference === "string"
      ? raw.support_reference
      : null;
  const rawCode =
    isRecord(raw) && typeof raw.error === "string"
      ? raw.error
      : isRecord(raw) && typeof raw.reason_code === "string"
        ? raw.reason_code
        : null;
  const kind = controlErrorKind(rawCode);
  return {
    kind,
    message: CONTROL_ERROR_TEXTS[language].kinds[kind],
    supportReference,
  };
}

export function controlApiProblemMessage(
  problem: ControlApiProblem,
  language: Language,
): string {
  return problem.supportReference === null
    ? problem.message
    : CONTROL_ERROR_TEXTS[language].withSupportReference(
        problem.message,
        problem.supportReference,
      );
}

function controlErrorKind(code: string | null): ControlErrorKind {
  switch (code) {
    case "goal_execution_running":
    case "chat_goal_execution_busy":
      return "goal_execution_busy";
    case "goal_revision_conflict":
    case "goal_command_conflict":
      return "goal_revision_conflict";
    case "goal_usage_pending":
      return "goal_usage_pending";
    case "production_cursor_stale":
      return "production_cursor_stale";
    case "production_plan_chat_private":
      return "production_plan_chat_private";
    case "configuration_version_conflict":
      return "configuration_conflict";
    case "access_control_revision_conflict":
    case "access_grant_revision_conflict":
    case "capability_policy_revision_conflict":
      return "configuration_conflict";
    case "unauthorized":
    case "account_sign_in_required":
    case "control_session_required":
      return "session_ended";
    case "forbidden":
    case "insufficient_role":
    case "organisation_role_insufficient":
      return "forbidden";
    case "organisation_create_invalid":
    case "organisation_owner_unverified":
    case "organisation_limit_reached":
    case "organisation_invitation_not_found":
    case "organisation_invitation_email_mismatch":
    case "organisation_invitation_closed":
    case "organisation_invitation_expired":
      return code;
    case "organisation_not_found":
      return "workspace_missing";
    case "commerce_action_not_found":
      return "commerce_action_missing";
    case "commerce_action_order_has_prepared_lines":
      return "commerce_order_has_prepared_lines";
    case "commerce_system_missing":
      return "commerce_system_missing";
    case "stale_merchant_revision":
    case "stale_resource_revision":
    case "revision_conflict":
      return "commerce_revision_conflict";
    case "inventory_receipt_already_applied":
      return "inventory_receipt_duplicate";
    case "inventory_count_shortage":
      return "inventory_count_shortage";
    case "inventory_receipt_invalid":
      return "inventory_receipt_invalid";
    case "bakery_run_not_found":
      return "bakery_run_not_found";
    case "bakery_scenario_stale":
      return "bakery_scenario_stale";
    case "bakery_workflow_stale":
      return "bakery_workflow_stale";
    case "bakery_workflow_human_intervention":
      return "bakery_workflow_human_intervention";
    case "bakery_workflow_proposal_closed":
      return "bakery_workflow_proposal_closed";
    case "bakery_scenario_invalid":
    case "bakery_production_scenario_invalid":
      return "bakery_scenario_invalid";
    case "bakery_agent_save_approval_invalid":
      return "bakery_agent_save_approval_invalid";
    case "idempotency_key_conflict":
      return "idempotency_key_conflict";
    case "approval_step_up_required":
      return "approval_step_up_required";
    case "default_account_replacement_required":
      return "default_account_replacement_required";
    case "default_account_replacement_invalid":
      return "default_account_replacement_invalid";
    case "credential_already_revoked":
      return "credential_already_revoked";
    case "provider_configuration_missing":
      return "provider_configuration_missing";
    case "provider_attempt_open":
      return "provider_attempt_open";
    case "codex_device_authorization_unavailable":
      return "codex_device_authorization_unavailable";
    case "codex_sign_in_address_invalid":
      return "codex_sign_in_address_invalid";
    case "codex_authorization_failed":
    case "codex_authorization_expired":
      return "codex_authorization_failed";
    case "codex_plan_usage_not_allowed":
      return "codex_plan_usage_not_allowed";
    case "codex_sign_in_unavailable":
      return "codex_sign_in_unavailable";
    case "agent_mailbox_not_connected":
    case "agent_mailbox_missing":
      return "agent_mailbox_missing";
    case "agent_mailbox_not_processing":
      return "agent_mailbox_not_processing";
    case "agent_mailbox_check_failed":
      return "agent_mailbox_check_failed";
    case "agent_mailbox_unassigned":
      return "agent_mailbox_unassigned";
    case "agent_mailbox_not_paused":
      return "agent_mailbox_not_paused";
    case "mailbox_sender_link_invalid":
      return "mailbox_sender_link_invalid";
    case "mailbox_sender_supplier_missing":
      return "mailbox_sender_supplier_missing";
    case "mailbox_sender_link_changed":
      return "mailbox_sender_link_changed";
    case "mailbox_sender_link_conflict":
      return "mailbox_sender_link_conflict";
    case "mailbox_sender_link_unavailable":
      return "mailbox_sender_link_unavailable";
    case "email_reply_not_found":
    case "email_reply_proposal_missing":
      return "email_reply_missing";
    case "email_reply_challenge_stale":
    case "email_reply_approval_stale":
      return "email_reply_stale";
    case "email_reply_invalidated":
      return "email_reply_invalidated";
    case "email_reply_expired":
      return "email_reply_expired";
    case "supplier_payout_read_unavailable":
      return "supplier_payout_read_unavailable";
    case "slack_channel_default_conflict":
      return "slack_channel_taken";
    case "slack_channel_destination_inactive":
      return "slack_channel_connection_inactive";
    case "terminal_collection_unresolved":
    case "terminal_collection_unverifiable":
      return code;
    default:
      // A refusal for access that no prompt resolved still says so, rather
      // than asking the person to try again.
      return code !== null &&
        (code.endsWith("_forbidden") || code.endsWith("_permission_required"))
        ? "forbidden"
        : "unknown";
  }
}

type ControlErrorTexts = Readonly<{
  /** The sentence of each kind of refusal. */
  kinds: Readonly<Record<ControlErrorKind, string>>;
  /** A sentence with the reference that support can look up. */
  withSupportReference: (message: string, reference: string) => string;
  /** A write with no session cookie: it does not go out. */
  sessionExpired: string;
  /** An accepted response with no JSON body. */
  unexpectedResponse: string;
}>;

/**
 * The Portal's words for a refused control request, in each language (Plan
 * 101). A new kind without its English and its Japanese sentence stops the
 * build. The control client words its own two failures with this list too.
 */
export const CONTROL_ERROR_TEXTS = defineMessages<ControlErrorTexts>({
  en: {
    kinds: {
      organisation_create_invalid:
        "Enter an organisation name of 1 to 120 characters.",
      organisation_owner_unverified:
        "Your Google account has no verified email. Sign in with a Google account that has a verified email.",
      organisation_limit_reached:
        "You own 5 organisations. A person can own at most 5. Delete one of your organisations, then try again.",
      organisation_invitation_not_found:
        "Pantry cannot find this invitation. Ask the sender for a new link.",
      organisation_invitation_email_mismatch:
        "This invitation is for a different email. Sign in with the Google account that received the invitation.",
      organisation_invitation_closed:
        "This invitation is closed. The sender revoked or replaced it, or another person accepted it. Ask the sender for a new link.",
      organisation_invitation_expired:
        "This invitation expired. Ask the sender for a new link.",
      goal_execution_busy:
        "Wait for the current turn to finish, then refresh the goal and try again.",
      goal_revision_conflict:
        "The goal changed. Review its latest state before saving again.",
      goal_usage_pending:
        "Model usage is unresolved. Refresh the goal after usage is settled.",
      production_cursor_stale:
        "Requests changed while loading. Refresh requests to continue.",
      production_plan_chat_private:
        "This chat is private. Share it in a Project first, then share it with the plan.",
      configuration_conflict:
        "This workspace changed in another session. Refresh and try again.",
      session_ended: "Your session has ended. Sign in and try again.",
      forbidden:
        "You do not have permission to do this. Ask an owner or admin of this workspace.",
      workspace_missing: "This workspace is no longer available.",
      commerce_action_missing:
        "This proposed change is no longer available. Refresh Operations.",
      commerce_order_has_prepared_lines:
        "An item of this order is already made, so the order cannot be cancelled. No money moved.",
      commerce_system_missing: "Connect a commerce system before continuing.",
      bakery_workflow_stale:
        "Another person applied a newer revision of this workflow.",
      bakery_workflow_human_intervention:
        "A person changed the same steps in the draft.",
      bakery_workflow_proposal_closed: "This proposal is already closed.",
      commerce_revision_conflict:
        "This commerce record changed in another session. Review the latest value before retrying.",
      inventory_count_shortage:
        "The count is below reserved stock. Resolve the affected reservations before applying this count.",
      inventory_receipt_duplicate:
        "This receipt line is already recorded. Close the dialog and review the updated stock.",
      inventory_receipt_invalid:
        "Review the receipt quantity, lot and expiry before recording the delivery.",
      bakery_run_not_found: "This saved run could not be found.",
      bakery_scenario_stale:
        "The source procedure changed. Reload it, review your inputs, and prepare a new scenario copy.",
      bakery_scenario_invalid:
        "Review the scenario inputs and assignments before preparing a new copy.",
      bakery_agent_save_approval_invalid:
        "This save approval is unavailable or expired. Dismiss it and ask the agent to prepare a new copy.",
      idempotency_key_conflict:
        "This request has already been handled. Refresh and try again.",
      approval_step_up_required: "Confirm your identity to continue.",
      default_account_replacement_required:
        "Choose a replacement default account before revoking this credential.",
      default_account_replacement_invalid:
        "That replacement account cannot take over as the default account. Choose an active account for the same provider.",
      credential_already_revoked: "This credential has already been revoked.",
      provider_attempt_open:
        "An earlier connection to this service is still open. Finish it in its window, or wait 10 minutes and try again.",
      provider_configuration_missing:
        "This integration is unavailable. Ask your Kiji Pantry administrator to configure it, then try again.",
      codex_device_authorization_unavailable:
        "Enable device code login in ChatGPT security settings or ask your OpenAI workspace admin to allow it, then try again.",
      codex_sign_in_address_invalid:
        "This is not the address of this ChatGPT sign-in. Copy the full address that starts with http://127.0.0.1:1455/auth/callback, then paste it again.",
      codex_authorization_failed:
        "ChatGPT did not complete the sign-in. Select Connect ChatGPT to start again.",
      codex_plan_usage_not_allowed:
        "ChatGPT did not allow Kiji Pantry to use your plan. Select Connect ChatGPT and allow plan usage.",
      codex_sign_in_unavailable:
        "OpenAI did not answer. Paste the same address again in a moment.",
      agent_mailbox_not_processing:
        "This mailbox is off. Turn it on to let its agent read new mail.",
      agent_mailbox_check_failed:
        "Pantry could not check Gmail for new mail. Try again.",
      agent_mailbox_missing: "This mailbox is not connected to the workspace.",
      agent_mailbox_unassigned:
        "Assign an agent to this mailbox before enabling processing.",
      agent_mailbox_not_paused:
        "Mailbox processing is not paused right now. Refresh to see the current state.",
      mailbox_sender_link_invalid:
        "This sender cannot be linked. Its address is not valid or belongs to this mailbox.",
      mailbox_sender_supplier_missing:
        "This supplier no longer exists. Choose another supplier.",
      mailbox_sender_link_changed:
        "The supplier link changed in another session. Refresh and try again.",
      mailbox_sender_link_conflict:
        "Another contact record already verifies this address, so the Inbox cannot change its link.",
      mailbox_sender_link_unavailable:
        "Pantry could not read or change the supplier link. Try again.",
      email_reply_missing:
        "This reply proposal is no longer available. The draft may have been deleted in Gmail.",
      email_reply_stale:
        "This reply changed since you previewed it. Review the latest version and approve again.",
      email_reply_invalidated:
        "The draft's recipient, subject, thread, or attachments changed in Gmail, which cancels this proposal.",
      email_reply_expired:
        "This reply proposal expired before it was approved.",
      supplier_payout_read_unavailable:
        "You do not have permission to read supplier payouts.",
      slack_channel_taken:
        "Another Kiji Pantry workspace already posts in this channel. Choose another channel, or remove it from that workspace first.",
      slack_channel_connection_inactive:
        "This Slack workspace is not connected. Connect it again, then add the channel.",
      terminal_collection_unresolved:
        "This counter has a card collection that is not finished. Finish or cancel the collection on the Register, then retire the counter.",
      terminal_collection_unverifiable:
        "Pantry could not read the last card collection of this counter. Try again in a minute.",
      unknown: "Pantry could not complete this request. Try again.",
    },
    withSupportReference: (message, reference) =>
      `${message} Support reference: ${reference}`,
    sessionExpired: "Your control session expired. Sign in again.",
    unexpectedResponse: "The server returned an unexpected response.",
  },
  ja: {
    kinds: {
      organisation_create_invalid:
        "組織の名前を 1〜120 文字で入力してください。",
      organisation_owner_unverified:
        "お使いの Google アカウントには、確認済みのメールアドレスがありません。確認済みのメールアドレスがある Google アカウントでログインしてください。",
      organisation_limit_reached:
        "あなたは 5 つの組織を所有しています。1 人が所有できる組織は 5 つまでです。組織を 1 つ削除してから、もう一度お試しください。",
      organisation_invitation_not_found:
        "Pantry はこの招待を見つけられません。送信者に新しいリンクを依頼してください。",
      organisation_invitation_email_mismatch:
        "この招待は別のメールアドレス宛てです。招待を受け取った Google アカウントでログインしてください。",
      organisation_invitation_closed:
        "この招待は終了しています。送信者が取り消したか置き換えたか、別の人が承諾しました。送信者に新しいリンクを依頼してください。",
      organisation_invitation_expired:
        "この招待は期限が切れました。送信者に新しいリンクを依頼してください。",
      goal_execution_busy:
        "現在のターンが終わるまで待ってから、目標を更新して、もう一度お試しください。",
      goal_revision_conflict:
        "目標が変更されました。もう一度保存する前に、最新の状態を確認してください。",
      goal_usage_pending:
        "モデルの使用量がまだ確定していません。使用量が確定してから、目標を更新してください。",
      production_cursor_stale:
        "読み込み中に依頼が変わりました。続けるには、依頼を更新してください。",
      production_plan_chat_private:
        "このチャットは非公開です。先にプロジェクトで共有してから、計画と共有してください。",
      configuration_conflict:
        "このワークスペースは別のセッションで変更されました。更新してから、もう一度お試しください。",
      session_ended:
        "セッションが終了しました。ログインしてから、もう一度お試しください。",
      forbidden:
        "この操作の権限がありません。このワークスペースのオーナーか管理者に依頼してください。",
      workspace_missing: "このワークスペースはもう利用できません。",
      commerce_action_missing:
        "この変更の提案はもう利用できません。ページを更新してください。",
      commerce_order_has_prepared_lines:
        "この注文の商品はすでに作られているため、注文をキャンセルできません。お金は動いていません。",
      commerce_system_missing: "続ける前に、販売システムを接続してください。",
      bakery_workflow_stale:
        "別の人が、このワークフローの新しいリビジョンを適用しました。",
      bakery_workflow_human_intervention:
        "下書きの同じ工程を、ほかの人が変更しました。",
      bakery_workflow_proposal_closed: "この提案はすでに終了しています。",
      commerce_revision_conflict:
        "この販売の記録は別のセッションで変更されました。最新の値を確認してから、もう一度お試しください。",
      inventory_count_shortage:
        "数えた数量が、取り置き中の在庫を下回っています。この棚卸しを適用する前に、該当する取り置きを解決してください。",
      inventory_receipt_duplicate:
        "この受領明細の行はすでに記録されています。ダイアログを閉じて、更新された在庫を確認してください。",
      inventory_receipt_invalid:
        "入荷を記録する前に、受領の数量、ロット、期限を確認してください。",
      bakery_run_not_found: "この保存済みの実行が見つかりませんでした。",
      bakery_scenario_stale:
        "元の手順が変更されました。読み込み直して入力を確認し、新しいシナリオのコピーを用意してください。",
      bakery_scenario_invalid:
        "新しいコピーを用意する前に、シナリオの入力と割り当てを確認してください。",
      bakery_agent_save_approval_invalid:
        "この保存の承認は利用できないか、期限が切れています。閉じてから、エージェントに新しいコピーの用意を依頼してください。",
      idempotency_key_conflict:
        "このリクエストはすでに処理されています。更新してから、もう一度お試しください。",
      approval_step_up_required: "続けるには、本人確認をしてください。",
      default_account_replacement_required:
        "この認証情報を取り消す前に、代わりの既定のアカウントを選んでください。",
      default_account_replacement_invalid:
        "そのアカウントは、既定のアカウントを引き継げません。同じ連携先の有効なアカウントを選んでください。",
      credential_already_revoked: "この認証情報はすでに取り消されています。",
      provider_attempt_open:
        "このサービスへの以前の接続がまだ開いています。そのウィンドウで完了するか、10 分待ってから、もう一度お試しください。",
      provider_configuration_missing:
        "この連携は利用できません。Kiji Pantry の管理者に設定を依頼してから、もう一度お試しください。",
      codex_device_authorization_unavailable:
        "ChatGPT のセキュリティ設定でデバイスコードによるログインを有効にするか、OpenAI のワークスペースの管理者に許可を依頼してから、もう一度お試しください。",
      codex_sign_in_address_invalid:
        "これはこの ChatGPT のログインのアドレスではありません。http://127.0.0.1:1455/auth/callback で始まるアドレス全体をコピーしてから、もう一度貼り付けてください。",
      codex_authorization_failed:
        "ChatGPT はログインを完了しませんでした。「ChatGPT を接続」を選んで、最初からやり直してください。",
      codex_plan_usage_not_allowed:
        "ChatGPT は、Kiji Pantry によるプランの利用を許可しませんでした。「ChatGPT を接続」を選んで、プランの利用を許可してください。",
      codex_sign_in_unavailable:
        "OpenAI から応答がありませんでした。少し待ってから、同じアドレスをもう一度貼り付けてください。",
      agent_mailbox_not_processing:
        "このメールボックスはオフです。エージェントが新しいメールを読めるように、オンにしてください。",
      agent_mailbox_check_failed:
        "Pantry は Gmail の新しいメールを確認できませんでした。もう一度お試しください。",
      agent_mailbox_missing:
        "このメールボックスはワークスペースに接続されていません。",
      agent_mailbox_unassigned:
        "処理を有効にする前に、このメールボックスにエージェントを割り当ててください。",
      agent_mailbox_not_paused:
        "メールボックスの処理は、現在一時停止していません。更新して、現在の状態を確認してください。",
      mailbox_sender_link_invalid:
        "この送信者はリンクできません。アドレスが正しくないか、このメールボックスのアドレスです。",
      mailbox_sender_supplier_missing:
        "この仕入れ先はもう存在しません。別の仕入れ先を選んでください。",
      mailbox_sender_link_changed:
        "仕入れ先とのリンクが別のセッションで変更されました。更新してから、もう一度お試しください。",
      mailbox_sender_link_conflict:
        "別の連絡先の記録がすでにこのアドレスを確認済みのため、受信トレイではリンクを変更できません。",
      mailbox_sender_link_unavailable:
        "Pantry は仕入れ先とのリンクを読み込むことも、変更することもできませんでした。もう一度お試しください。",
      email_reply_missing:
        "この返信の提案はもう利用できません。下書きが Gmail で削除された可能性があります。",
      email_reply_stale:
        "プレビューした後に、この返信が変更されました。最新の版を確認して、もう一度承認してください。",
      email_reply_invalidated:
        "Gmail で下書きの宛先、件名、スレッド、または添付ファイルが変更されたため、この提案は取り消されました。",
      email_reply_expired: "この返信の提案は、承認される前に期限が切れました。",
      supplier_payout_read_unavailable:
        "仕入れ先への支払いを表示する権限がありません。",
      slack_channel_taken:
        "別の Kiji Pantry のワークスペースが、すでにこのチャンネルに投稿しています。別のチャンネルを選ぶか、先にそのワークスペースからこのチャンネルを外してください。",
      slack_channel_connection_inactive:
        "この Slack ワークスペースは接続されていません。もう一度接続してから、チャンネルを追加してください。",
      terminal_collection_unresolved:
        "このカウンターには、完了していないカード決済の受け付けがあります。レジで受け付けを完了するか取り消してから、カウンターを停止してください。",
      terminal_collection_unverifiable:
        "Pantry はこのカウンターの最後のカード決済の受け付けを読み込めませんでした。1 分後にもう一度お試しください。",
      unknown:
        "Pantry はこのリクエストを完了できませんでした。もう一度お試しください。",
    },
    withSupportReference: (message, reference) =>
      `${message}サポート用の参照番号: ${reference}`,
    sessionExpired:
      "セッションの期限が切れました。もう一度ログインしてください。",
    unexpectedResponse: "サーバーから予期しない応答が返されました。",
  },
});
