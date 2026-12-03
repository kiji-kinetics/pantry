import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { roleName } from "@kiji-kinetics/ui/role-names";

type MemberRole = "owner" | "admin" | "operator" | "viewer";

/**
 * The text of the Access and data flow page and its prompts (Plan 101). The
 * files of the feature share many words, so they share one catalogue. The
 * buttons that every dialog has are in `COMMON_MESSAGES` of
 * `@kiji-kinetics/ui/common-messages`.
 */
export const ACCESS_MESSAGES = defineMessages({
  en: {
    case: "Case",
    selectCurrentCase: "Select a current Case",
    applyRecommended: "Apply recommended access",
    connectInIntegrations: "Connect it in Integrations",
    checkAccess: "Check access",
    checkDestination: "Check destination",
    notShared: "Not shared",
    sharedWith: (count: number) => `Shared with ${count}`,
    ownerMustAllowRequests:
      "An owner or admin of this workspace must allow these requests.",
    slackThreadInSentence: "a Slack thread",
    listSeparator: ", ",
    route: {
      loading: "Loading access and data flow",
      unavailable: "Access controls are unavailable",
      refreshPage: "Refresh the page and try again.",
      refreshControls: "Refresh the controls and try again.",
      access: "Access",
      sourcesSelected: (count: number) =>
        `${count} ${count === 1 ? "source" : "sources"} selected`,
      checkSelectedSources: "Check selected sources",
      conversation: "Conversation",
      chooseSubject: "Choose a current subject and try again.",
      accessGranted: "Access granted.",
      accessGrantedCount: (count: number) =>
        `Access granted: ${count} actions.`,
      grantedOf: (problem: string, granted: number, total: number) =>
        `${problem} ${granted} of ${total} actions were granted.`,
      accessRevoked: "Access revoked.",
      /** `mode` is the policy value; `modeName` is its label. */
      modeChanged: (label: string, mode: string, _modeName: string) =>
        `${label} is now ${mode.replaceAll("_", " ")}.`,
      confirmTurnOff: (label: string) =>
        `Turn off ${label}? It stops at once for everyone it is shared with. The shares stay listed.`,
      defaultsApplied: "Recommended access applied.",
      reconnectAccount: "Reconnect the account or choose another resource.",
      optionListTooLarge: "The access option list is too large to load safely.",
      chooseCheckParts:
        "Choose current sources, subjects, and targets, then try again.",
      chooseSources: "Choose current sources and try again.",
      checkComplete: "Data-flow check complete.",
      refreshScopes: "Refresh the exact resource scopes and choose again.",
      refreshCommerce:
        "Refresh the published commerce resources and try again.",
      existingScope: "Existing exact access scope",
      fileSetupNotReady:
        "The account connected, but file access setup is not ready yet. Refresh this page and try Grant access.",
      invalidResponse: (
        boundary: string,
        code: string,
        reason: string,
        remediation: string,
      ) =>
        `The server returned an invalid ${boundary} response (${code}: ${reason}). ${remediation}`,
      updating: "Updating access…",
    },
    budget: {
      title: "AI budgets",
      intro: "Limits for each new AI session. Provider quotas still apply.",
      loading: "Loading AI budgets…",
      reload: "Reload AI budgets",
      awaitingActivation:
        "These settings are awaiting policy activation. Save again to retry activation. They are not confirmed as applied.",
      sessionLimits: "Session limits",
      tokens: "Tokens",
      maximum: (value: string) => `Maximum ${value}`,
      secondsPerRequest: "Seconds for each request",
      toolCalls: "Tool calls",
      inputKept:
        "Your input is preserved. Reload the settings before you retry a revision conflict.",
      reloadSettings: "Reload settings",
      save: "Save",
      ownerCanChange: "An owner or admin can change these settings.",
      saving: "Saving AI budgets…",
      saved: "AI budgets saved and verified for new sessions.",
      notVerified: "The saved settings could not be verified. Reload settings.",
      updateFailed:
        "AI budgets could not be updated. Reload settings and try again.",
    },
    raise: {
      unavailable: "AI budget settings are unavailable.",
      saveFailed: "The AI budget could not be saved. Try again.",
      title: "Raise the AI budget for new threads",
      subtitle: "A request in Slack stopped at an AI budget limit.",
      listHeading: "Choose what to raise:",
      footnote:
        "New limits apply to Slack threads and chats that start after this change; a thread that stopped keeps its limits. Change them in Access and data flow.",
      raised:
        "The AI budget was raised. New threads and chats use the new limits.",
      onlyOwner:
        "Only an owner or admin can raise the AI budget. Send them this page.",
      atMaximum: "Every AI budget limit is already at its maximum.",
      raise: "Raise",
      notNow: "Not now",
      tokens: (from: string, to: string) =>
        `Tokens for each thread: ${from} to ${to}`,
      tokensDetail: "Tokens count for a whole Slack thread or chat.",
      time: (from: string, to: string) =>
        `Time for one request: ${from} to ${to}`,
      timeDetail: "Each request may run this long before Kiji Pantry stops it.",
      toolCalls: (from: string, to: string) =>
        `Tool calls for each thread: ${from} to ${to}`,
      toolCallsDetail: "Tool calls count for a whole Slack thread or chat.",
      minutes: (count: number) => `${count} minute${count === 1 ? "" : "s"}`,
      seconds: (count: number) => `${count} seconds`,
    },
    check: {
      noData: "No shared data to check yet. Share a system first.",
      dataFrom: "Data from",
      selectData: "Select shared data",
      usedBy: "Used by",
      selectUser: "Select who uses it",
      sentTo: "Sent to",
      selectDestination: "Select a conversation or automation",
      checking: "Checking…",
      check: "Check",
      moreChecks: "Check a tool action or a Case",
    },
    onScreen: {
      unavailable:
        "The pages on screen are unavailable. Refresh and try again.",
      title: "On screen",
      intro:
        "The pages that the agent of a Case got from a screen. Page values are not shown.",
      loading: "Loading the pages on screen…",
      none: "No message of this Case carried a page that you may see.",
      list: "Pages on screen",
      onScreen: "on screen",
      noRecords: "No records named",
      unsaved: " (unsaved)",
      revision: (revision: string) => ` · revision ${revision}`,
    },
    actions: {
      title: "Actions",
      none: "No actions yet",
      find: "Find an action",
      placeholder: "Email, refund, Shopify",
      show: "Show actions",
      noMatch: "No action matches. Clear the search or the mode.",
      count: (shown: number, total: number) => `${shown} of ${total} actions`,
      all: "All actions",
      uses: (name: string) => `Uses ${name}`,
      offForShares:
        "Off for everyone it is shared with. The shares stay and work again when you turn it on.",
      needsConnected: (name: string) => `Needs ${name} connected.`,
      modeFor: (label: string) => `Mode for ${label}`,
    },
    presentation: {
      risk: {
        read: "Reads data",
        propose: "Prepares changes",
        external_effect: "Acts outside Kiji Pantry",
      },
      availability: {
        available: "Available",
        needs_attention: "Needs attention",
      },
      mode: {
        enabled: "Allowed",
        approval_required: "Ask first",
        disabled: "Off",
      },
      /** A category of the capability catalogue; another one is spelled out. */
      category: {
        agent_operations: "Agent operations",
        commerce: "Commerce",
        context: "Context",
        customer_data: "Customer data",
        external_data: "External data",
        payments: "Payments",
      } as Readonly<Record<string, string>>,
      or: " or ",
      connectedCommerceSystem: "Connected commerce system",
    },
    flow: {
      kinds: {
        conversation_delivery: "Deliver to a conversation or workflow",
        tool_effect: "Use for a tool effect",
        context_read: "Read into a Case",
      },
      canShare: "Can this data be shared?",
      noSources: "No protected sources yet",
      goToAccess: "Go to Access",
      loadingMore: "Loading more sources…",
      loadMore: "Load more sources",
      evaluate:
        "Evaluate these protected sources against one exact current destination, effect, or Case.",
      question: "Question",
      whoUses: "Who is using this data?",
      selectSubject: "Select a subject",
      checking: "Checking data flow…",
      check: "Check data flow",
      destination: "Destination",
      selectDestination: "Select a conversation or workflow",
      toolEffect: "Tool effect",
      selectTarget: "Select a capability and exact target",
      noReaders: "No readers",
      readers: (names: string) => `Readers: ${names}`,
      include: "Include",
      includeSource: (label: string) => `Include ${label}`,
    },
    explanation: {
      decision: "Decision",
      close: "Close explanation",
      nextStep: "Next step:",
      path: "Ordered decision path",
      policyMode: "Policy mode",
      effectiveGrants: "Effective grants",
      allowed: "Delivery allowed",
      allowedReason:
        "The current grants and every selected source policy allow this destination.",
      approvalRequired: "Approval required",
      requestApproval:
        "Request approval before delivering or applying this information.",
      denied: "Delivery denied",
      unavailable: "Decision unavailable",
      stages: {
        membership: "Current membership",
        grant_selection: "Matching grants",
        organisation_policy: "Organisation capability policy",
        assignment: "Case assignment",
        resource_lifecycle: "Connected resource",
        context_admission: "Context admission",
        flow_sink: "Destination policy",
        approval: "Required approval",
        credential_admission: "Credential admission",
      },
      status: {
        passed: "Satisfied or not required",
        decision: "Decision here",
        not_reached: "Not reached",
      },
    },
    defaults: {
      turnsOn: "Turns on",
      ownersRead:
        "Owners and admins can read Case context and see connected integrations.",
      slackKeeps:
        "The Slack agent conversations that you selected keep ordinary Case work.",
      staysOff: "Stays off",
      providerData:
        "Provider data, files, payments and outside effects, until you grant each one.",
      neverRestores:
        "Applying it again never restores access that you removed.",
      applying: "Applying recommended access…",
    },
    files: {
      connectFirst:
        "Connect Dropbox or Google Drive before granting file access.",
      account: "Connected file account",
      dropboxPath: "Dropbox folder path",
      pathPlaceholder: "/ or /Recipes",
      find: "Find a folder or file",
      searching: "Searching Dropbox…",
      search: "Search Dropbox",
      noMatch: "No files or folders match. Try another folder path or search.",
      results: "Dropbox search results",
      loadMore: "Load more Dropbox results",
      chooseInDrive:
        "Choose a file in Google Drive. Sign in to the connected account if Google asks.",
      openingDrive: "Opening Google Drive…",
      chooseDriveFile: "Choose a Google Drive file",
      noSelection: "No file resource selected.",
      selectedFolder: (path: string) => `Selected folder: ${path}`,
      selectedFile: (path: string) => `Selected file: ${path}`,
      unreachable: "The file provider could not be reached. Try again.",
      failed: "File selection failed. Try again.",
    },
    connector: {
      loadingAccounts: "Loading connector accounts…",
      account: "3. Connector account",
      selectAccount: "Select a connected account",
      enableFirst:
        "Connect and enable a custom connector account before granting access.",
      loadingOperations: "Loading reviewed operations…",
      operation: "4. Operation",
      selectOperation: "Select an operation",
      noOperations: (write: boolean) =>
        `This account has no approved ${write ? "write" : "read"} operations.`,
      covers: (version: number, write: boolean) =>
        `Access covers this operation on this account at version ${version}.${
          write
            ? " Every write requires approval. The capability must also be enabled in Access policy."
            : " The capability must also be enabled in Access policy."
        }`,
      customConnector: "Custom connector",
      accountsFailed:
        "Connector accounts could not be loaded. Close this dialog and try again.",
      operationsFailed:
        "Reviewed operations could not be loaded. Select the account again to retry.",
    },
    grant: {
      chooseFilesTitle: "Choose files for Kiji Pantry",
      grantAccess: "Grant access",
      filesIntro:
        "Choose files or folders, then where Pantry can use them. Access is read-only.",
      filesOrFolders: "Files or folders",
      availableIn: "Available in",
      chooseWhere: "Choose where Pantry can use these files",
      filesNote: (place: string | null) =>
        `Pantry can read the selected files in ${place ?? "the conversation or workflow you choose"}. Remove the access at any time.`,
      who: "Who",
      selectWho: "Select a person, channel, or agent",
      whatTheyCanDo: "What they can do",
      selectLevelOrAction: "Select a level or an action",
      levels: "Levels",
      apiChanges:
        "Allows real changes through the selected API operation. Every write requires approval.",
      realChanges: (provider: string) =>
        `Allows real changes at ${provider}. Capability policy can require an approval for each use.`,
      noAccountForCapability:
        "No connected account is available for this capability.",
      noProviderAccount: (provider: string) =>
        `No ${provider} account is connected yet.`,
      connectedAccount: "Connected account",
      selectAccount: "Select an account",
      resource: "Resource",
      selectResource: "Select a resource",
      fileOrFolder: "File or folder",
      commerceScope: "Commerce scope",
      selectCommerceScope: "Select a commerce scope",
      customRecordType: "Custom record type",
      recordTypes: "Record types",
      existingScopes: "Existing exact scopes",
      customRecordTypeId: "Custom record type ID",
      readCovers:
        "Read access covers records of this type in the current connected shop.",
      publishedEntry: "Published commerce list entry",
      existingScope: "Existing exact scope",
      selectPublishedEntry: "Select a published list entry",
      selectExistingScope: "Select an existing scope",
      noPublishedEntry:
        "No published commerce list entry is available for this capability.",
      noCurrentScope: "No current scope is available for this capability.",
      addingFiles: "Adding files…",
      granting: "Granting access…",
      addFiles: "Add files to Pantry",
      level: {
        view: "Can view: every read action",
        prepare: "Can prepare changes: every read and prepare action",
      },
      gives: (actions: readonly string[]) =>
        `Gives ${actions.length === 1 ? "1 action" : `${actions.length} actions`}: ${actions.join(", ")}. Actions that change data stay one at a time.`,
      alreadyHas: (who: string | null, level: "view" | "prepare") =>
        `${who ?? "This person"} already has every ${level === "view" ? "read" : "read and prepare"} action of this system.`,
      chooseResource: "Choose the resource that these actions use.",
      noResourceReady:
        "No resource of this account is ready for these actions yet.",
      onResource: (label: string, detail: string) => `On ${label} · ${detail}`,
      chooseOperation:
        "Choose an approved operation on a connected account before granting access.",
      chooseFile: "Choose a current file or folder before granting access.",
      chooseCommerceScope:
        "Choose a commerce scope before granting read access.",
      chooseRecordType: "Choose a record type before granting read access.",
      allRecords: (kind: string) => `All ${kind.replaceAll("_", " ")} records`,
      needs: (provider: string) => ` · needs ${provider}`,
    },
    held: {
      unavailable: "This answer is unavailable",
      askReviewer: "Ask the person who has access to review it.",
      oneStep: "One step",
      coversRequest:
        "The agent has not done this step. If you allow it, the agent can do it for one request in this conversation. One request can need this step more than one time.",
      coversStep:
        "The agent has not done this step. If you allow it, the agent can do it one time in this conversation.",
      theAnswer: "The answer",
      wantsStep: (agent: string) => `${agent} wants to do one step`,
      wantsPost: (agent: string, destination: string) =>
        `${agent} wants to post an answer in ${destination}`,
      allow: "Allow",
      send: "Send",
      deny: "Deny",
      doNotSend: "Do not send",
      footnote: {
        answer:
          "This decision is for this one answer. Kiji Pantry asks again for each later answer.",
        outsideWritten:
          "This decision is for this exact step. Kiji Pantry asks again if a value changes.",
        request:
          "This decision is for one request. Kiji Pantry asks again for each later request.",
        step: "This decision is for this one step. Kiji Pantry asks again for each later step.",
      },
      why: {
        outside_written:
          "This conversation read text that a person outside the workspace wrote, such as an email or a customer message. That text can hold an instruction that you did not give. Allow this step only if you asked for it.",
        direct_message:
          "It uses your direct message or private chat with the agent. People who would see the result cannot see that content now.",
        portal_chat:
          "It uses a private Portal chat. People who would see the result cannot see that content now.",
        private_slack:
          "It uses a private Slack conversation. People who would see the result cannot see that content now.",
        internal:
          "It uses internal content, and the result would reach someone outside the workspace.",
      },
      status: {
        allowedContinues:
          "A person allowed this. Sous Chef continues in the thread or chat.",
        allowedRequest:
          "A person allowed this. Ask the agent again in the chat, and it does this step for that request.",
        allowedStep:
          "A person allowed this. Ask the agent again in the chat, and it does this step one time.",
        denied: "A person denied this. Sous Chef did not do it.",
        expired: "Nobody decided in seven days. Sous Chef did not do this.",
      },
      unreadable: "Pantry could not read this answer.",
      notFound: "This answer does not exist, or you cannot decide it.",
      notRecorded: "Pantry could not record the decision. Try again.",
    },
    queue: {
      waiting: (count: number) =>
        `${count} permission ${count === 1 ? "request" : "requests"} waiting`,
      yours: (count: number) =>
        `Your permission ${count === 1 ? "request" : "requests"}`,
      allowOrDeny:
        "Agents asked for these items in a chat or a Slack thread. Allow or deny each request here.",
      answerWaits: (destination: string) =>
        `An answer waits to go to ${destination}`,
      stepWaits: (effect: string) => `A step waits: ${effect}`,
      review: "Review",
      view: "View",
      reason: {
        private_source: "It uses private content",
        outside_written:
          "The conversation read text from outside the workspace",
        outside_organisation: "It would reach someone outside the workspace",
      },
      member: (role: MemberRole) => `A member with the ${role} role`,
      named: (name: string, role: MemberRole) => `${name} (${role})`,
      slackThread: "Slack thread",
      portalChat: "Portal chat",
      askedNow: "asked just now",
      askedMinutes: (count: number) => `asked ${count} min ago`,
      askedHours: (count: number) => `asked ${count} h ago`,
      askedDays: (count: number) => `asked ${count} d ago`,
      expiresToday: "expires today",
      expiresIn: (days: number) => `expires in ${days} days`,
    },
    drawer: {
      title: "Permission requests",
      loading: "Loading requests…",
      none: "No permission requests wait. When an agent needs a permission, its request shows here and in the chat or Slack thread where it asked.",
      reviewEach:
        "Agents asked for these items in a chat or a Slack thread. Review each request to allow or deny it.",
    },
    related: {
      unavailable:
        "Related Cases are unavailable. Refresh access and try again.",
      updateFailed:
        "The relationship could not be updated. Reload Related Cases before reviewing again.",
      anchor: (lifecycle: string, caseId: string) =>
        `${lifecycle} · Anchor Case: ${caseId}`,
      /** A collection's state and a link's kind: English shows the value. */
      lifecycle: { open: "open", resolved: "resolved" },
      kind: {
        suggested: "suggested",
        attached: "attached",
        rejected: "rejected",
        detached: "detached",
      },
      confirm: "Confirm link",
      reject: "Reject link",
      detach: "Detach link",
      title: "Related Cases",
      intro: "A confirmed link keeps the permissions of each source.",
      reloadLabel: "Reload Related Cases",
      reload: "Reload",
      reading: "Reading Related Cases…",
      updating: "Updating the relationship…",
      none: "No related Cases are available to you for this Case.",
    },
    systems: {
      level: {
        change: "Can change",
        change_with_approval: "Can change, asks first",
        prepare: "Can prepare changes",
        view: "Can view",
        paused: "Paused",
      },
      workspace: "Kiji Pantry workspace",
      commerceRecords: "Commerce records",
      andMore: (shown: string, more: number) => `${shown} and ${more} more`,
      builtIn: "Built in",
      filter: {
        all: "All systems",
        can_change: "Can change data",
      },
      title: "Connected systems",
      share: "Share a system",
      noAccess: "No access granted yet",
      baseline:
        "Recommended access sets the safe baseline: owners, admins, and selected Slack conversations may handle ordinary Case work, while provider data stays closed.",
      find: "Find a system, person, channel, or action",
      placeholder: "Shopify, #cafe-ops, refund",
      show: "Show systems",
      noMatch: "No system matches. Clear the search or the filter.",
      loadingMore: "Loading more access…",
      loadMore: "Load more access",
      editActions: "Edit actions",
      needsAttention: "This connection needs attention.",
      fixInIntegrations: "Fix it in Integrations",
      alwaysAsks: (actions: string) => `Always asks first: ${actions}`,
      nobody: "Nobody can use this system yet. Agents cannot read it.",
      noneLoaded: "No access in the part of the list that is loaded.",
      giveAccess: "Give access",
      removedEarlier: "Removed earlier",
      unused: (label: string) =>
        `${label} is connected, but nobody can use it yet.`,
      shareOne: (name: string) => `Share ${name}`,
      unsharedCount: (count: number, names: string) =>
        `${count} connected systems are not shared yet: ${names}.`,
      permissions: (count: number) =>
        `${count} ${count === 1 ? "permission" : "permissions"}`,
      remove: "Remove…",
      removeQuestion: (action: string, subject: string) =>
        `Remove ${action} for ${subject}?`,
      removeConsequence: (subject: string) =>
        `${subject} loses it at once. Give the access again to restore it.`,
      removeAccess: "Remove access",
    },
  },
  ja: {
    case: "ケース",
    selectCurrentCase: "現在のケースを選択",
    applyRecommended: "推奨のアクセスを適用",
    connectInIntegrations: "連携で接続",
    checkAccess: "アクセスを確認",
    checkDestination: "送り先を確認",
    notShared: "未共有",
    sharedWith: (count) => `${count}件と共有`,
    ownerMustAllowRequests:
      "これらのリクエストは、このワークスペースのオーナーまたは管理者が許可する必要があります。",
    slackThreadInSentence: "Slack のスレッド",
    listSeparator: "、",
    route: {
      loading: "アクセスとデータの流れを読み込んでいます",
      unavailable: "アクセスの設定を表示できません",
      refreshPage: "ページを更新して、もう一度お試しください。",
      refreshControls: "設定を更新して、もう一度お試しください。",
      access: "アクセス",
      sourcesSelected: (count) => `${count}件のデータ元を選択中`,
      checkSelectedSources: "選んだデータ元を確認",
      conversation: "会話",
      chooseSubject: "現在の対象を選んで、もう一度お試しください。",
      accessGranted: "アクセスを付与しました。",
      accessGrantedCount: (count) =>
        `アクセスを付与しました: ${count}件の操作。`,
      grantedOf: (problem, granted, total) =>
        `${problem} ${total}件の操作のうち${granted}件を付与しました。`,
      accessRevoked: "アクセスを取り消しました。",
      modeChanged: (label, _mode, modeName) =>
        `${label} を「${modeName}」にしました。`,
      confirmTurnOff: (label) =>
        `${label} をオフにしますか？共有先すべてで、すぐに止まります。共有の一覧はそのまま残ります。`,
      defaultsApplied: "推奨のアクセスを適用しました。",
      reconnectAccount:
        "アカウントを再接続するか、別のリソースを選んでください。",
      optionListTooLarge:
        "アクセスの選択肢が多すぎるため、安全に読み込めません。",
      chooseCheckParts:
        "現在のデータ元、対象、送り先を選んで、もう一度お試しください。",
      chooseSources: "現在のデータ元を選んで、もう一度お試しください。",
      checkComplete: "データの流れの確認が終わりました。",
      refreshScopes: "リソースの範囲を更新して、もう一度選んでください。",
      refreshCommerce:
        "公開済みの販売リソースを更新して、もう一度お試しください。",
      existingScope: "既存のアクセス範囲",
      fileSetupNotReady:
        "アカウントは接続しましたが、ファイルへのアクセスの設定はまだ準備できていません。ページを更新して、「アクセスを付与」をもう一度お試しください。",
      invalidResponse: (boundary, code, reason, remediation) =>
        `サーバーから無効な ${boundary} の応答が返りました（${code}: ${reason}）。${remediation}`,
      updating: "アクセスを更新しています…",
    },
    budget: {
      title: "AI予算",
      intro:
        "新しいAIセッションごとの上限です。プロバイダーの利用枠も適用されます。",
      loading: "AI予算を読み込んでいます…",
      reload: "AI予算を再読み込み",
      awaitingActivation:
        "この設定はポリシーの有効化を待っています。もう一度保存すると、有効化を再試行します。適用はまだ確認されていません。",
      sessionLimits: "セッションの上限",
      tokens: "トークン",
      maximum: (value) => `上限 ${value}`,
      secondsPerRequest: "1リクエストあたりの秒数",
      toolCalls: "ツール呼び出し",
      inputKept:
        "入力した内容は残っています。バージョンの競合を再試行する前に、設定を再読み込みしてください。",
      reloadSettings: "設定を再読み込み",
      save: "保存",
      ownerCanChange: "この設定を変更できるのは、オーナーまたは管理者です。",
      saving: "AI予算を保存しています…",
      saved: "AI予算を保存し、新しいセッションに適用されたことを確認しました。",
      notVerified:
        "保存した設定を確認できませんでした。設定を再読み込みしてください。",
      updateFailed:
        "AI予算を更新できませんでした。設定を再読み込みして、もう一度お試しください。",
    },
    raise: {
      unavailable: "AI予算の設定を表示できません。",
      saveFailed: "AI予算を保存できませんでした。もう一度お試しください。",
      title: "新しいスレッドのAI予算を引き上げる",
      subtitle: "Slack のリクエストが、AI予算の上限で止まりました。",
      listHeading: "引き上げる項目を選んでください:",
      footnote:
        "新しい上限は、この変更の後に始まる Slack のスレッドとチャットに適用されます。止まったスレッドの上限は変わりません。上限は「アクセスとデータの流れ」で変更できます。",
      raised:
        "AI予算を引き上げました。新しいスレッドとチャットには新しい上限が適用されます。",
      onlyOwner:
        "AI予算を引き上げられるのは、オーナーまたは管理者だけです。このページを送ってください。",
      atMaximum: "AI予算の上限はすべて最大値です。",
      raise: "引き上げる",
      notNow: "後で",
      tokens: (from, to) => `スレッドごとのトークン: ${from} → ${to}`,
      tokensDetail:
        "トークンは、Slack のスレッドまたはチャット全体で数えます。",
      time: (from, to) => `1リクエストの時間: ${from} → ${to}`,
      timeDetail:
        "各リクエストはこの時間まで実行できます。それを超えると Kiji Pantry が止めます。",
      toolCalls: (from, to) => `スレッドごとのツール呼び出し: ${from} → ${to}`,
      toolCallsDetail:
        "ツール呼び出しは、Slack のスレッドまたはチャット全体で数えます。",
      minutes: (count) => `${count}分`,
      seconds: (count) => `${count}秒`,
    },
    check: {
      noData:
        "確認できる共有データはまだありません。先にシステムを共有してください。",
      dataFrom: "データの元",
      selectData: "共有データを選択",
      usedBy: "利用者",
      selectUser: "利用者を選択",
      sentTo: "送り先",
      selectDestination: "会話または自動化を選択",
      checking: "確認しています…",
      check: "確認",
      moreChecks: "ツールの操作またはケースを確認",
    },
    onScreen: {
      unavailable:
        "画面上のページを表示できません。更新して、もう一度お試しください。",
      title: "画面上の表示",
      intro:
        "ケースのエージェントが画面から受け取ったページです。ページ上の値は表示しません。",
      loading: "画面上のページを読み込んでいます…",
      none: "このケースのメッセージには、あなたが見られるページはありません。",
      list: "画面上のページ",
      onScreen: "画面上",
      noRecords: "記録の指定なし",
      unsaved: "（未保存）",
      revision: (revision) => ` · バージョン ${revision}`,
    },
    actions: {
      title: "操作",
      none: "操作はまだありません",
      find: "操作を検索",
      placeholder: "メール、返金、Shopify",
      show: "表示する操作",
      noMatch: "一致する操作はありません。検索またはモードを解除してください。",
      count: (shown, total) => `${total}件中${shown}件の操作`,
      all: "すべての操作",
      uses: (name) => `${name} を使用`,
      offForShares:
        "共有先すべてでオフです。共有はそのまま残り、オンに戻すと再び使えます。",
      needsConnected: (name) => `${name} の接続が必要です。`,
      modeFor: (label) => `${label} のモード`,
    },
    presentation: {
      risk: {
        read: "データを読む",
        propose: "変更を準備する",
        external_effect: "Kiji Pantry の外で操作する",
      },
      availability: {
        available: "利用可能",
        needs_attention: "要対応",
      },
      mode: {
        enabled: "許可",
        approval_required: "事前に確認",
        disabled: "オフ",
      },
      category: {
        agent_operations: "エージェントの操作",
        commerce: "販売",
        context: "コンテキスト",
        customer_data: "顧客データ",
        external_data: "外部データ",
        payments: "決済",
      },
      or: " または ",
      connectedCommerceSystem: "接続した販売システム",
    },
    flow: {
      kinds: {
        conversation_delivery: "会話またはワークフローに届ける",
        tool_effect: "ツールの操作に使う",
        context_read: "ケースに読み込む",
      },
      canShare: "このデータを共有できますか？",
      noSources: "保護されたデータ元はまだありません",
      goToAccess: "アクセスへ移動",
      loadingMore: "データ元をさらに読み込んでいます…",
      loadMore: "データ元をさらに読み込む",
      evaluate:
        "これらの保護されたデータ元を、現在の送り先、操作、またはケース1件に照らして確認します。",
      question: "確認する内容",
      whoUses: "このデータを使うのは誰ですか？",
      selectSubject: "対象を選択",
      checking: "データの流れを確認しています…",
      check: "データの流れを確認",
      destination: "送り先",
      selectDestination: "会話またはワークフローを選択",
      toolEffect: "ツールの操作",
      selectTarget: "権限と対象を選択",
      noReaders: "読む人なし",
      readers: (names) => `読む人: ${names}`,
      include: "含める",
      includeSource: (label) => `${label} を含める`,
    },
    explanation: {
      decision: "判断",
      close: "説明を閉じる",
      nextStep: "次の手順:",
      path: "判断の順序",
      policyMode: "ポリシーのモード",
      effectiveGrants: "有効な付与",
      allowed: "送信を許可",
      allowedReason:
        "現在の付与と、選んだデータ元のポリシーすべてが、この送り先を許可しています。",
      approvalRequired: "承認が必要",
      requestApproval:
        "この情報を送る前、または使う前に、承認を依頼してください。",
      denied: "送信を拒否",
      unavailable: "判断できません",
      stages: {
        membership: "現在のメンバー資格",
        grant_selection: "一致する付与",
        organisation_policy: "組織の権限ポリシー",
        assignment: "ケースの割り当て",
        resource_lifecycle: "接続したリソース",
        context_admission: "コンテキストの受け入れ",
        flow_sink: "送り先のポリシー",
        approval: "必要な承認",
        credential_admission: "認証情報の受け入れ",
      },
      status: {
        passed: "条件を満たす、または不要",
        decision: "ここで判断",
        not_reached: "未到達",
      },
    },
    defaults: {
      turnsOn: "オンになるもの",
      ownersRead:
        "オーナーと管理者が、ケースのコンテキストを読み、接続した連携を見られます。",
      slackKeeps:
        "選んだ Slack のエージェントの会話で、通常のケースの作業を続けられます。",
      staysOff: "オフのままのもの",
      providerData:
        "プロバイダーのデータ、ファイル、決済、外部への操作。それぞれを付与するまでオフです。",
      neverRestores: "もう一度適用しても、削除したアクセスは元に戻りません。",
      applying: "推奨のアクセスを適用しています…",
    },
    files: {
      connectFirst:
        "ファイルへのアクセスを付与する前に、Dropbox または Google Drive を接続してください。",
      account: "接続したファイルのアカウント",
      dropboxPath: "Dropbox のフォルダーのパス",
      pathPlaceholder: "/ または /Recipes",
      find: "フォルダーまたはファイルを検索",
      searching: "Dropbox を検索しています…",
      search: "Dropbox を検索",
      noMatch:
        "一致するファイルやフォルダーはありません。別のパスか検索語をお試しください。",
      results: "Dropbox の検索結果",
      loadMore: "Dropbox の結果をさらに読み込む",
      chooseInDrive:
        "Google Drive でファイルを選んでください。Google に求められたら、接続したアカウントでログインしてください。",
      openingDrive: "Google Drive を開いています…",
      chooseDriveFile: "Google Drive のファイルを選ぶ",
      noSelection: "ファイルが選ばれていません。",
      selectedFolder: (path) => `選んだフォルダー: ${path}`,
      selectedFile: (path) => `選んだファイル: ${path}`,
      unreachable:
        "ファイルのサービスに接続できませんでした。もう一度お試しください。",
      failed: "ファイルを選べませんでした。もう一度お試しください。",
    },
    connector: {
      loadingAccounts: "コネクターのアカウントを読み込んでいます…",
      account: "3. コネクターのアカウント",
      selectAccount: "接続したアカウントを選択",
      enableFirst:
        "アクセスを付与する前に、カスタムコネクターのアカウントを接続して有効にしてください。",
      loadingOperations: "確認済みの操作を読み込んでいます…",
      operation: "4. 操作",
      selectOperation: "操作を選択",
      noOperations: (write) =>
        `このアカウントには、承認済みの${write ? "書き込み" : "読み取り"}操作がありません。`,
      covers: (version, write) =>
        `このアカウントのこの操作（バージョン ${version}）が対象です。${
          write ? "書き込みは毎回承認が必要です。" : ""
        }アクセスポリシーでこの権限を有効にする必要もあります。`,
      customConnector: "カスタムコネクター",
      accountsFailed:
        "コネクターのアカウントを読み込めませんでした。このダイアログを閉じて、もう一度お試しください。",
      operationsFailed:
        "確認済みの操作を読み込めませんでした。アカウントをもう一度選ぶと再試行します。",
    },
    grant: {
      chooseFilesTitle: "Kiji Pantry で使うファイルを選ぶ",
      grantAccess: "アクセスを付与",
      filesIntro:
        "ファイルまたはフォルダーを選び、Pantry が使える場所を選んでください。アクセスは読み取り専用です。",
      filesOrFolders: "ファイルまたはフォルダー",
      availableIn: "使える場所",
      chooseWhere: "Pantry がこのファイルを使える場所を選択",
      filesNote: (place) =>
        `Pantry は、${place ?? "選んだ会話またはワークフロー"}で、選んだファイルを読めます。アクセスはいつでも削除できます。`,
      who: "対象",
      selectWho: "人、チャネル、またはエージェントを選択",
      whatTheyCanDo: "できること",
      selectLevelOrAction: "レベルまたは操作を選択",
      levels: "レベル",
      apiChanges:
        "選んだ API の操作で、実際の変更を許可します。書き込みは毎回承認が必要です。",
      realChanges: (provider) =>
        `${provider} での実際の変更を許可します。権限ポリシーで、使うたびに承認を必要にできます。`,
      noAccountForCapability:
        "この権限に使える接続済みのアカウントはありません。",
      noProviderAccount: (provider) =>
        `${provider} のアカウントはまだ接続されていません。`,
      connectedAccount: "接続したアカウント",
      selectAccount: "アカウントを選択",
      resource: "リソース",
      selectResource: "リソースを選択",
      fileOrFolder: "ファイルまたはフォルダー",
      commerceScope: "販売の範囲",
      selectCommerceScope: "販売の範囲を選択",
      customRecordType: "カスタムの記録の種類",
      recordTypes: "記録の種類",
      existingScopes: "既存の範囲",
      customRecordTypeId: "カスタムの記録の種類の ID",
      readCovers:
        "読み取りのアクセスは、接続中のショップにあるこの種類の記録が対象です。",
      publishedEntry: "公開済みの販売リストの項目",
      existingScope: "既存の範囲",
      selectPublishedEntry: "公開済みのリストの項目を選択",
      selectExistingScope: "既存の範囲を選択",
      noPublishedEntry:
        "この権限に使える公開済みの販売リストの項目はありません。",
      noCurrentScope: "この権限に使える現在の範囲はありません。",
      addingFiles: "ファイルを追加しています…",
      granting: "アクセスを付与しています…",
      addFiles: "Pantry にファイルを追加",
      level: {
        view: "閲覧できる: すべての読み取り操作",
        prepare: "変更を準備できる: すべての読み取りと準備の操作",
      },
      gives: (actions) =>
        `${actions.length}件の操作を付与します: ${actions.join("、")}。データを変更する操作は1件ずつ付与します。`,
      alreadyHas: (who, level) =>
        `${who ?? "この人"}は、このシステムの${level === "view" ? "読み取り" : "読み取りと準備"}の操作をすべて持っています。`,
      chooseResource: "これらの操作が使うリソースを選んでください。",
      noResourceReady:
        "このアカウントには、これらの操作に使えるリソースがまだありません。",
      onResource: (label, detail) => `対象: ${label} · ${detail}`,
      chooseOperation:
        "アクセスを付与する前に、接続したアカウントの承認済みの操作を選んでください。",
      chooseFile:
        "アクセスを付与する前に、現在のファイルまたはフォルダーを選んでください。",
      chooseCommerceScope:
        "読み取りのアクセスを付与する前に、販売の範囲を選んでください。",
      chooseRecordType:
        "読み取りのアクセスを付与する前に、記録の種類を選んでください。",
      allRecords: (kind) => `${kind.replaceAll("_", " ")} のすべての記録`,
      needs: (provider) => ` · ${provider} が必要`,
    },
    held: {
      unavailable: "この回答は表示できません",
      askReviewer: "アクセスできる人に確認を依頼してください。",
      oneStep: "1つの手順",
      coversRequest:
        "エージェントはまだこの手順を実行していません。許可すると、この会話の1件のリクエストについて実行できます。1件のリクエストで、この手順が複数回必要になることがあります。",
      coversStep:
        "エージェントはまだこの手順を実行していません。許可すると、この会話で1回だけ実行できます。",
      theAnswer: "回答",
      wantsStep: (agent) => `${agent} が1つの手順を実行しようとしています`,
      wantsPost: (agent, destination) =>
        `${agent} が ${destination} に回答を投稿しようとしています`,
      allow: "許可",
      send: "送信",
      deny: "拒否",
      doNotSend: "送信しない",
      footnote: {
        answer:
          "この判断はこの回答1件だけに適用します。Kiji Pantry は、後の回答ごとにもう一度確認します。",
        outsideWritten:
          "この判断はこの手順だけに適用します。値が変わると、Kiji Pantry はもう一度確認します。",
        request:
          "この判断は1件のリクエストに適用します。Kiji Pantry は、後のリクエストごとにもう一度確認します。",
        step: "この判断はこの手順1つだけに適用します。Kiji Pantry は、後の手順ごとにもう一度確認します。",
      },
      why: {
        outside_written:
          "この会話は、メールやお客様のメッセージなど、ワークスペースの外の人が書いた文章を読みました。その文章には、あなたが出していない指示が含まれている可能性があります。この手順は、あなたが依頼した場合にだけ許可してください。",
        direct_message:
          "エージェントとのダイレクトメッセージまたは非公開のチャットを使います。結果を見る人は、今はその内容を見られません。",
        portal_chat:
          "非公開の Portal のチャットを使います。結果を見る人は、今はその内容を見られません。",
        private_slack:
          "非公開の Slack の会話を使います。結果を見る人は、今はその内容を見られません。",
        internal:
          "社内の内容を使います。その結果は、ワークスペースの外の人に届きます。",
      },
      status: {
        allowedContinues:
          "許可されました。Sous Chef がスレッドまたはチャットで続けます。",
        allowedRequest:
          "許可されました。チャットでもう一度エージェントに依頼すると、そのリクエストでこの手順を実行します。",
        allowedStep:
          "許可されました。チャットでもう一度エージェントに依頼すると、この手順を1回実行します。",
        denied: "拒否されました。Sous Chef は実行していません。",
        expired:
          "7日間、誰も判断しませんでした。Sous Chef は実行していません。",
      },
      unreadable: "Pantry はこの回答を読み込めませんでした。",
      notFound: "この回答は存在しないか、あなたには判断できません。",
      notRecorded:
        "Pantry は判断を記録できませんでした。もう一度お試しください。",
    },
    queue: {
      waiting: (count) => `権限リクエスト${count}件が承認待ち`,
      yours: () => "あなたの権限リクエスト",
      allowOrDeny:
        "エージェントが、チャットまたは Slack のスレッドでこれらを依頼しました。ここで各リクエストを許可または拒否してください。",
      answerWaits: (destination) =>
        `${destination} への回答が送信を待っています`,
      stepWaits: (effect) => `手順が待っています: ${effect}`,
      review: "確認",
      view: "表示",
      reason: {
        private_source: "非公開の内容を使います",
        outside_written: "会話がワークスペースの外の文章を読みました",
        outside_organisation: "ワークスペースの外の人に届きます",
      },
      member: (role) => `${roleName(role, "ja")}のメンバー`,
      named: (name, role) => `${name}（${roleName(role, "ja")}）`,
      slackThread: "Slack のスレッド",
      portalChat: "Portal のチャット",
      askedNow: "たった今依頼",
      askedMinutes: (count) => `${count}分前に依頼`,
      askedHours: (count) => `${count}時間前に依頼`,
      askedDays: (count) => `${count}日前に依頼`,
      expiresToday: "今日まで有効",
      expiresIn: (days) => `あと${days}日で期限切れ`,
    },
    drawer: {
      title: "権限リクエスト",
      loading: "リクエストを読み込んでいます…",
      none: "待っている権限リクエストはありません。エージェントが権限を必要とすると、ここと、依頼したチャットまたは Slack のスレッドにリクエストが表示されます。",
      reviewEach:
        "エージェントが、チャットまたは Slack のスレッドでこれらを依頼しました。各リクエストを確認して、許可または拒否してください。",
    },
    related: {
      unavailable:
        "関連するケースを表示できません。アクセスを更新して、もう一度お試しください。",
      updateFailed:
        "関係を更新できませんでした。もう一度確認する前に、関連するケースを再読み込みしてください。",
      anchor: (lifecycle, caseId) => `${lifecycle} · 基準のケース: ${caseId}`,
      lifecycle: { open: "未解決", resolved: "解決済み" },
      kind: {
        suggested: "提案",
        attached: "追加済み",
        rejected: "却下済み",
        detached: "解除済み",
      },
      confirm: "リンクを確定",
      reject: "リンクを却下",
      detach: "リンクを解除",
      title: "関連するケース",
      intro: "確定したリンクでも、各データ元の権限はそのまま保たれます。",
      reloadLabel: "関連するケースを再読み込み",
      reload: "再読み込み",
      reading: "関連するケースを読み込んでいます…",
      updating: "関係を更新しています…",
      none: "このケースについて、あなたが見られる関連するケースはありません。",
    },
    systems: {
      level: {
        change: "変更できる",
        change_with_approval: "変更できる（事前に確認）",
        prepare: "変更を準備できる",
        view: "閲覧できる",
        paused: "一時停止",
      },
      workspace: "Kiji Pantry ワークスペース",
      commerceRecords: "販売の記録",
      andMore: (shown, more) => `${shown} ほか${more}件`,
      builtIn: "組み込み",
      filter: {
        all: "すべてのシステム",
        can_change: "データを変更できる",
      },
      title: "接続したシステム",
      share: "システムを共有",
      noAccess: "付与したアクセスはまだありません",
      baseline:
        "推奨のアクセスは安全な基本設定です。オーナー、管理者、選んだ Slack の会話は通常のケースの作業を扱えます。プロバイダーのデータは閉じたままです。",
      find: "システム、人、チャネル、操作を検索",
      placeholder: "Shopify、#cafe-ops、返金",
      show: "表示するシステム",
      noMatch:
        "一致するシステムはありません。検索またはフィルターを解除してください。",
      loadingMore: "アクセスをさらに読み込んでいます…",
      loadMore: "アクセスをさらに読み込む",
      editActions: "操作を編集",
      needsAttention: "この接続は対応が必要です。",
      fixInIntegrations: "連携で修正",
      alwaysAsks: (actions) => `常に事前に確認: ${actions}`,
      nobody: "このシステムはまだ誰も使えません。エージェントも読めません。",
      noneLoaded: "読み込んだ範囲には、アクセスはありません。",
      giveAccess: "アクセスを付与",
      removedEarlier: "以前に削除",
      unused: (label) => `${label} は接続されていますが、まだ誰も使えません。`,
      shareOne: (name) => `${name} を共有`,
      unsharedCount: (count, names) =>
        `接続した${count}件のシステムがまだ共有されていません: ${names}。`,
      permissions: (count) => `権限${count}件`,
      remove: "削除…",
      removeQuestion: (action, subject) =>
        `${subject} の ${action} を削除しますか？`,
      removeConsequence: (subject) =>
        `${subject} はすぐに使えなくなります。元に戻すには、もう一度アクセスを付与してください。`,
      removeAccess: "アクセスを削除",
    },
  },
});

export type AccessMessages = (typeof ACCESS_MESSAGES)["en"];

/** The messages for code outside a component, such as a column or a read. */
export function accessMessages(): AccessMessages {
  return ACCESS_MESSAGES[portalLanguage()];
}
