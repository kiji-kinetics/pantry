import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/**
 * The text of a custom connector: the authoring form, the review drawer, the
 * account setup and the write approval. Its files share it, and the results
 * of a press read it outside a component.
 */
export const CUSTOM_CONNECTOR_MESSAGES = defineMessages({
  en: {
    whatToConnect: "What would you like to connect?",
    requestPlaceholder:
      "Connect our delivery service so I can check shipment status and create shipping labels.",
    requestHint:
      "Add the app name and what you want it to do. An API docs link helps.",
    continueInChat: "Continue in chat",
    adminAddsConnectors: "A workspace admin can add custom connectors.",
    connectAnotherApp: "Connect another app",
    anotherApp: "Another app",
    definitionEditor: "Custom connector definition",
    connectionMethod: "Connection method",
    buildWithAi: "Build with AI",
    importJson: "Import JSON",
    connectorDefinition: "Connector definition",
    loadedFile: (name: string) => `Loaded ${name}`,
    orPasteJson: "Or paste the JSON",
    pasteDefinition: "Paste the complete definition",
    keepKeysOut: "Keep API keys out of the definition.",
    checkingDefinition: "Checking definition…",
    reviewDefinition: "Review definition",
    fileTooLarge: "Choose a JSON definition smaller than 1 MB.",
    fileUnreadable:
      "Unable to read this file. Choose it again or paste the JSON definition.",
    loadingConnector: "Loading custom connector…",
    noRevision: "This connector has no revision to review.",
    untitledConnector: "Untitled connector",
    destinationAndOperations: "Destination and operations",
    apiDestination: "API destination",
    whatItCanDo: "What this connector can do",
    rejectedBecause: (reason: string) => `Rejected: ${reason}`,
    thisConnector: "this connector",
    editDefinition: "Edit the definition",
    retireRevisionOpen: "Retire revision…",
    retireQuestion: (revision: number) => `Retire version ${revision}?`,
    retireConsequence:
      "Agents stop using it. Its accounts need a newer reviewed version.",
    retireRevision: "Retire revision",
    resumeConnector: "Resume connector",
    removeConnectorOpen: "Remove connector…",
    removeQuestion: (name: string) => `Remove ${name}?`,
    removeConsequence:
      "Its definition and revisions are deleted. To use this API again, add the connector again.",
    removeConnector: "Remove connector",
    disableConnectorOpen: "Disable connector…",
    disableQuestion: (name: string) => `Disable ${name}?`,
    disableConsequence:
      "Agents stop using it and its accounts at once. Resume it to use it again.",
    disableConnector: "Disable connector",
    definitionJson: "Definition JSON",
    saveDefinition: "Save the definition",
    loadingWriteApproval: "Loading write approval…",
    reviewProposedAction: "Review proposed action",
    createRecord: "Create a record in the connected account.",
    updateRecord: "Update the selected record in the connected account.",
    account: "Account",
    actionReceipt: "Action receipt",
    actionConfirmed: "Action confirmed",
    actionResult: "Action result",
    recorded: (when: string, reference: string) =>
      `Recorded ${when} · Reference ${reference}`,
    decideOnWrite: "Decide on this write",
    outcomeUnknown: "Outcome unknown",
    checkRecordsFirst:
      "Check the provider’s records before recording an outcome. This action will stay unresolved until the provider outcome is confirmed.",
    retrySendsKey: (header: string) =>
      `A retry sends the same key in the ${header} header. The service must apply one write for each key, as the reviewed definition states. You can also check the provider’s records and record the outcome.`,
    retrySameKey: "Retry with the same key",
    providerOutcome: "Provider outcome",
    evidence: "Evidence or provider reference",
    saveOutcome: "Save outcome",
    reconciliationOutcomes: {
      indeterminate: "I can’t confirm yet",
      confirmed: "The provider confirms the change happened",
      failed: "The provider confirms no change happened",
    },
    importOrPaste:
      "Import a definition JSON file or paste the complete definition.",
    saved: "Saved.",
    invalidJson: "Use valid JSON for the connector definition.",
    notObject: "The connector definition must be a JSON object.",
    revisionRetired: "Revision retired.",
    signInNotFinished:
      "The sign-in did not finish, so nothing changed. Try again.",
    writeNotApproved: "The write could not be approved. Try again.",
    chooseOutcome: "Choose an outcome and enter the provider evidence.",
    actionUpdated: "Action updated.",
    uncertainReconcile:
      "The provider outcome is uncertain. Reconcile it before any retry.",
    uncertainRetry:
      "The provider outcome is uncertain. Retry with the same key, or reconcile it.",
    loadFailed: "Unable to load custom connectors. Try again.",
    saveFailed: "Unable to save. Check your connection and try again.",
    retryWithKeyIn: (header: string) => ` · can retry with a key in ${header}`,
    effects: {
      read: "Reads data",
      external_record_create: "Creates records after approval",
      external_record_update: "Updates records after approval",
    },
    reviewStates: {
      draft: "Draft",
      validated: "Ready for review",
      approved: "Approved",
      rejected: "Rejected",
      retired: "Retired",
    },
    approvalNeeded: "Approval needed",
    approvedReadyToRun: "Approved · ready to run",
    runningAction: "Running action",
    confirmed: "Confirmed",
    failed: "Failed",
    approvalExpired: "Approval expired",
    definitionField: "definition",
    reviewAndRetry: "Review the definition and try again.",
    whatWillBeSent: "What will be sent",
    noFields: "This request has no query or body fields.",
    previewUnavailable: {
      permission_required:
        "A workspace admin can review the request values and approve this action.",
      definition_unavailable:
        "The reviewed definition is unavailable. Refresh the connector before approving this action.",
      input_invalid:
        "The proposed request could not be verified. Ask for a new proposal before approving.",
    },
    setupDefinitionGone:
      "The definition of this setup is no longer available. Close it and open the connector again.",
    approveAndConnect: "Approve and connect",
    approve: "Approve",
    approving: "Approving…",
    approval: "Approval",
    accounts: "Accounts",
    connectAnotherAccount: "Connect another account",
    manageAgentAccess: "Manage agent access",
    replaceApiKey: "Replace API key",
    reconnectAccount: "Reconnect account",
    useReviewedVersion: (revision: number) =>
      `Use reviewed version ${revision}`,
    cancelSetup: "Cancel setup",
    backToAccounts: "Back to accounts",
    apiKey: "API key",
    keyHint: (guidance: string) =>
      `${guidance} Pantry stores it encrypted, and agents never see it.`,
    reject: "Reject",
    reasonForAuthor: "Reason for the author",
    rejectRevision: "Reject revision",
    notValidYet: "This definition is not valid yet. Edit it, then approve.",
    approvedDone: "Approved.",
    approvedAndConnected: "Approved and connected.",
    rejectedDone: "Rejected.",
    connectedDone: "Connected.",
    setupCancelled: "Setup cancelled.",
    accountGone: "This account is no longer connected. Go back to accounts.",
    approveBeforeConnect:
      "Approve this definition before you connect an account.",
    enterApiKey: "Enter the API key.",
    trySetupAgain: "Try the setup again.",
    saveKey: "Save key",
    update: "Update",
    credentialGuidance: {
      unknown: "Use the key of the account that you connect.",
      basic:
        "Paste the API key only. Pantry sends it with Basic authentication and an empty password.",
      authorization:
        "Paste the complete Authorization header value, with the prefix that the service needs.",
      bare: "Paste the API key only, without a header name or a Bearer prefix.",
    },
    updateAccountConnection: "Update account connection",
    connectYourAccount: "Connect your account",
    setupStates: {
      awaiting_credential: "API key needed",
      credential_stored: "Ready to test",
      testing: "Testing",
      verified: "Verified",
      failed: "Test failed",
      cancelled: "Cancelled",
      expired: "Expired",
    },
    setupGuidance: {
      testing: "The connection test is still running. Try again in a moment.",
      failed: "The test failed. Check the API key and its permissions.",
      cancelled: "This setup was cancelled.",
      expired: "This setup expired.",
    },
  },
  ja: {
    whatToConnect: "何を接続しますか？",
    requestPlaceholder:
      "配送サービスを接続して、配送状況の確認と送り状の作成をできるようにしてください。",
    requestHint:
      "アプリの名前と、させたいことを書いてください。APIドキュメントのリンクがあると役立ちます。",
    continueInChat: "チャットで続ける",
    adminAddsConnectors:
      "カスタムコネクタを追加できるのは、ワークスペースの管理者です。",
    connectAnotherApp: "ほかのアプリを接続",
    anotherApp: "ほかのアプリ",
    definitionEditor: "カスタムコネクタの定義",
    connectionMethod: "接続方法",
    buildWithAi: "AI で作成",
    importJson: "JSON を読み込む",
    connectorDefinition: "コネクタの定義",
    loadedFile: (name) => `${name} を読み込みました`,
    orPasteJson: "または JSON を貼り付け",
    pasteDefinition: "定義全体を貼り付けてください",
    keepKeysOut: "定義にAPIキーを含めないでください。",
    checkingDefinition: "定義を確認しています…",
    reviewDefinition: "定義を確認",
    fileTooLarge: "1 MB 未満の JSON 定義を選んでください。",
    fileUnreadable:
      "このファイルを読み込めません。もう一度選ぶか、JSON 定義を貼り付けてください。",
    loadingConnector: "カスタムコネクタを読み込んでいます…",
    noRevision: "このコネクタには、確認するバージョンがありません。",
    untitledConnector: "名前のないコネクタ",
    destinationAndOperations: "送信先と操作",
    apiDestination: "API の送信先",
    whatItCanDo: "このコネクタでできること",
    rejectedBecause: (reason) => `却下の理由: ${reason}`,
    thisConnector: "このコネクタ",
    editDefinition: "定義を編集",
    retireRevisionOpen: "バージョンを廃止…",
    retireQuestion: (revision) => `バージョン ${revision} を廃止しますか？`,
    retireConsequence:
      "エージェントはこのバージョンを使わなくなります。このバージョンのアカウントには、確認済みの新しいバージョンが必要です。",
    retireRevision: "バージョンを廃止",
    resumeConnector: "コネクタを再開",
    removeConnectorOpen: "コネクタを削除…",
    removeQuestion: (name) => `${name} を削除しますか？`,
    removeConsequence:
      "定義とすべてのバージョンを削除します。この API をもう一度使うには、コネクタを追加し直してください。",
    removeConnector: "コネクタを削除",
    disableConnectorOpen: "コネクタを無効にする…",
    disableQuestion: (name) => `${name} を無効にしますか？`,
    disableConsequence:
      "エージェントは、このコネクタとそのアカウントをすぐに使わなくなります。もう一度使うには、再開してください。",
    disableConnector: "コネクタを無効にする",
    definitionJson: "定義の JSON",
    saveDefinition: "定義を保存",
    loadingWriteApproval: "書き込みの承認を読み込んでいます…",
    reviewProposedAction: "提案された操作の確認",
    createRecord: "接続したアカウントにレコードを作成します。",
    updateRecord: "接続したアカウントで、選んだレコードを更新します。",
    account: "アカウント",
    actionReceipt: "操作の記録",
    actionConfirmed: "操作を確認しました",
    actionResult: "操作の結果",
    recorded: (when, reference) => `${when}に記録 · 参照番号 ${reference}`,
    decideOnWrite: "この書き込みの判断",
    outcomeUnknown: "結果が不明",
    checkRecordsFirst:
      "結果を記録する前に、サービス側の記録を確認してください。サービス側の結果を確認するまで、この操作は未解決のままです。",
    retrySendsKey: (header) =>
      `再試行では、同じキーを ${header} ヘッダーで送ります。確認済みの定義のとおり、サービスはキーごとに1回だけ書き込みを反映する必要があります。サービス側の記録を確認して、結果を記録することもできます。`,
    retrySameKey: "同じキーで再試行",
    providerOutcome: "サービス側の結果",
    evidence: "根拠、またはサービス側の参照番号",
    saveOutcome: "結果を保存",
    reconciliationOutcomes: {
      indeterminate: "まだ確認できません",
      confirmed: "変更が反映されたことを、サービス側で確認しました",
      failed: "変更が反映されていないことを、サービス側で確認しました",
    },
    importOrPaste:
      "定義の JSON ファイルを読み込むか、定義全体を貼り付けてください。",
    saved: "保存しました。",
    invalidJson: "コネクタの定義には、有効な JSON を使ってください。",
    notObject: "コネクタの定義は、JSON オブジェクトにしてください。",
    revisionRetired: "バージョンを廃止しました。",
    signInNotFinished:
      "ログインが完了しなかったため、何も変更していません。もう一度お試しください。",
    writeNotApproved:
      "書き込みを承認できませんでした。もう一度お試しください。",
    chooseOutcome: "結果を選び、サービス側の根拠を入力してください。",
    actionUpdated: "操作を更新しました。",
    uncertainReconcile:
      "サービス側の結果が不明です。再試行の前に、結果を照合してください。",
    uncertainRetry:
      "サービス側の結果が不明です。同じキーで再試行するか、結果を照合してください。",
    loadFailed:
      "カスタムコネクタを読み込めませんでした。もう一度お試しください。",
    saveFailed:
      "保存できませんでした。インターネット接続を確認して、もう一度お試しください。",
    retryWithKeyIn: (header) => ` · ${header} のキーで再試行できます`,
    effects: {
      read: "データを読み取ります",
      external_record_create: "承認後にレコードを作成します",
      external_record_update: "承認後にレコードを更新します",
    },
    reviewStates: {
      draft: "下書き",
      validated: "確認待ち",
      approved: "承認済み",
      rejected: "却下済み",
      retired: "廃止済み",
    },
    approvalNeeded: "承認が必要",
    approvedReadyToRun: "承認済み · 実行できます",
    runningAction: "実行中",
    confirmed: "確認済み",
    failed: "失敗",
    approvalExpired: "承認の期限切れ",
    definitionField: "定義",
    reviewAndRetry: "定義を確認して、もう一度お試しください。",
    whatWillBeSent: "送信する内容",
    noFields: "このリクエストには、クエリや本文のフィールドがありません。",
    previewUnavailable: {
      permission_required:
        "リクエストの値を確認してこの操作を承認できるのは、ワークスペースの管理者です。",
      definition_unavailable:
        "確認済みの定義を読み込めません。この操作を承認する前に、コネクタを再読み込みしてください。",
      input_invalid:
        "提案されたリクエストを確認できませんでした。承認する前に、新しい提案を依頼してください。",
    },
    setupDefinitionGone:
      "この設定の定義はもうありません。閉じてから、コネクタをもう一度開いてください。",
    approveAndConnect: "承認して接続",
    approve: "承認",
    approving: "承認しています…",
    approval: "承認",
    accounts: "アカウント",
    connectAnotherAccount: "別のアカウントを接続",
    manageAgentAccess: "エージェントのアクセスを管理",
    replaceApiKey: "APIキーを差し替え",
    reconnectAccount: "アカウントを再接続",
    useReviewedVersion: (revision) => `確認済みのバージョン ${revision} を使う`,
    cancelSetup: "設定を中止",
    backToAccounts: "アカウントに戻る",
    apiKey: "APIキー",
    keyHint: (guidance) =>
      `${guidance}Pantry はキーを暗号化して保存します。エージェントがキーを見ることはありません。`,
    reject: "却下",
    reasonForAuthor: "作成者に伝える理由",
    rejectRevision: "このバージョンを却下",
    notValidYet:
      "この定義はまだ有効ではありません。編集してから承認してください。",
    approvedDone: "承認しました。",
    approvedAndConnected: "承認して接続しました。",
    rejectedDone: "却下しました。",
    connectedDone: "接続しました。",
    setupCancelled: "設定を中止しました。",
    accountGone:
      "このアカウントはもう接続されていません。アカウントに戻ってください。",
    approveBeforeConnect:
      "アカウントを接続する前に、この定義を承認してください。",
    enterApiKey: "APIキーを入力してください。",
    trySetupAgain: "もう一度設定してください。",
    saveKey: "キーを保存",
    update: "更新",
    credentialGuidance: {
      unknown: "接続するアカウントのキーを使ってください。",
      basic:
        "APIキーだけを貼り付けてください。Pantry は Basic 認証で、パスワードを空にして送ります。",
      authorization:
        "Authorization ヘッダーの値を、サービスが必要とする接頭辞も含めて、すべて貼り付けてください。",
      bare: "ヘッダー名や Bearer 接頭辞を付けずに、APIキーだけを貼り付けてください。",
    },
    updateAccountConnection: "アカウントの接続を更新",
    connectYourAccount: "アカウントを接続",
    setupStates: {
      awaiting_credential: "APIキーが必要",
      credential_stored: "テストできます",
      testing: "テスト中",
      verified: "検証済み",
      failed: "テストに失敗",
      cancelled: "中止",
      expired: "期限切れ",
    },
    setupGuidance: {
      testing:
        "接続テストはまだ実行中です。少し待ってから、もう一度お試しください。",
      failed: "テストに失敗しました。APIキーとその権限を確認してください。",
      cancelled: "この設定は中止されました。",
      expired: "この設定は期限が切れました。",
    },
  },
});

export type CustomConnectorMessages = (typeof CUSTOM_CONNECTOR_MESSAGES)["en"];

/** The custom connector text in the Portal's language, outside a component. */
export function customConnectorMessages(): CustomConnectorMessages {
  return CUSTOM_CONNECTOR_MESSAGES[portalLanguage()];
}
