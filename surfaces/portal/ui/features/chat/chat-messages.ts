import type { ProjectRole } from "@kiji-kinetics/control-api";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/**
 * The text of the chat panel and the chat page (Plan 101): the frame, the
 * thread list, the composer and the messages. The words that several chat
 * files share are here too, so each one has one home. A card or a dialog
 * with text of its own keeps its catalogue in its own file.
 */
export const CHAT_MESSAGES = defineMessages({
  en: {
    somethingWentWrong: "Something went wrong. Try again.",
    tryAgain: "Try again",
    cancel: "Cancel",
    save: "Save",
    saving: "Saving…",
    loading: "Loading…",
    newChat: "New chat",
    you: "You",
    assistant: "Assistant",
    project: "Project",
    defaultProject: "Default project",
    editProject: "Edit project",
    restoreChat: "Restore chat",
    permanentlyDeleteChat: "Permanently delete chat",
    brief: "Brief",
    references: "References",
    chats: "Chats",
    sources: "Sources",
    retry: "Retry",
    done: "Done",
    shareWithProject: "Share with project",
    role: {
      viewer: "Viewer",
      editor: "Editor",
      owner: "Owner",
    } satisfies Record<ProjectRole, string>,
    sharing: {
      readAudience: "Could not read the destination audience.",
      chooseShared: "Choose a shared project.",
      chooseChat: "Choose a chat first.",
      chatUnavailable: "This chat is no longer available.",
      savedNotRefreshed:
        "Sharing was saved. The sidebar could not finish updating. Close this dialog and refresh before moving the chat again.",
      moveShared: "Move shared chat",
      chatVisibility: "Chat visibility",
      loadingProjectMembers: "Loading project members…",
      whoCanSee: "Who can see this chat?",
      keepPrivate: "Keep private",
      keepPrivateHint: "Use project context. Only you see this chat.",
      shareHint: "Members can see existing history and attachments.",
      historyAvailable:
        "Existing history and attachments will be available to this project’s members.",
      projectMembers: "Project members",
      newMembersHint:
        "New members also see the shared history. Viewed history cannot be taken back.",
      movePrivately: "Move privately",
      sharingFailed: "Sharing did not finish. Try again.",
      turnRunning:
        "A turn is running. Share or move this chat after it finishes.",
      historyForbidden:
        "Some history or attachments cannot be shared with this audience. Keep this chat private.",
      shareConflict:
        "The chat or its audience changed. Close this dialog and review the move again.",
      destinationGone:
        "This destination is no longer available. Refresh and try again.",
      shareRole: {
        viewer: "Viewer — read shared work",
        editor: "Editor — contribute to shared work",
        owner: "Owner — manage access and deletion",
      } satisfies Record<ProjectRole, string>,
      accessNote:
        "Members read the brief, the references and shared chats. Other chats stay private.",
      readAccess: "Could not read project access.",
      choosePerson: "Choose a person to share this project with.",
      roleFor: (name: string) => `Role for ${name}`,
      removeMember: (name: string) => `Remove ${name}`,
      remove: "Remove",
      manageAccessTo: (project: string) => `Manage access to ${project}`,
      sharedProject: "Shared project",
      shareProject: "Share project",
      projectAccess: "Project access",
      loadingMembers: "Loading members…",
      person: "Person",
      chooseTeamMember: "Choose a team member",
      access: "Access",
      addMember: "Add member",
      updateFailed: "Could not update project access. Try again.",
      lastOwner:
        "Assign another owner before removing or changing the last owner.",
      referenceUnavailable:
        "Some project references cannot be shared with this person. Keep this project private.",
      noPermission: "You no longer have permission to manage this project.",
      accessChanged:
        "Project access changed. Close and reopen this panel, then try again.",
    },
    signInAgain: {
      updateChat: "Sign in again to update this chat.",
      saveFeedback: "Sign in again to save feedback.",
      saveDraft: "Sign in again to save this draft.",
      markRead: "Sign in again to mark chat read.",
      stopResponse: "Sign in again to stop this response.",
      answerRequest: "Sign in again to answer this request.",
      continueConversation: "Sign in again to continue this conversation.",
      changeProjects: "Sign in again to change projects.",
      deleteChats: "Sign in again to delete chats.",
      startProjectChat: "Sign in again to start a project chat.",
      forkChat: "Sign in again to fork this chat.",
      changeGoal: "Sign in again to change the goal.",
      actOnDraft: "Sign in again to act on this draft.",
      actOnChange: "Sign in again to act on this change.",
      actOnSideCase: "Sign in again to act on this side Case.",
      shareChats: "Sign in again to share chats.",
      manageAccess: "Sign in again to manage project access.",
    },
    request: {
      draftChanged: "This draft changed in another window.",
      readConversation: "Could not read the conversation.",
      readConnection: "Could not read the AI connection.",
      readProjects: "Could not read chat projects.",
      saveFeedback: "Could not save response feedback.",
      saveDraft: "Could not save the draft.",
      unreadableResponse:
        "The server returned an unreadable chat response. Refresh to check the saved conversation.",
      interrupted: (status: number) =>
        `The chat request was interrupted (HTTP ${status}). Checking the saved conversation; retry the response when available.`,
      readResponse: "Could not read the chat response.",
      noLongerAvailable: "This chat is no longer available to your account.",
      loadFailed: (status: number, error: string | null) =>
        `Could not load chat (HTTP ${status}${error === null ? "" : `: ${error}`}). Try again.`,
      turnRunning: "A turn is running. Move this chat after it finishes.",
      orderChanged:
        "The chat order changed in another window. Refresh and try again.",
      blockedWork:
        "This chat has a failed response or queued messages. Retry the response or remove the queued messages, then move it.",
      projectRequestFailed: (status: number) =>
        `The project request did not finish (HTTP ${status}). Refresh and try again.`,
      readProjectList: "Could not read the projects.",
      readProjectWork: "Could not read this project's work.",
      moveNotAllowed:
        "This work can only move to a shared project you can edit, or to the default project.",
      chatRunning: "This chat is running. Move it when the response finishes.",
      workChanged: "This work changed in another window, so it was not moved.",
      defaultProjectDelete:
        "This is the default project. Make another project the default before deleting it.",
      sharedChatsFirst:
        "Move or delete the shared chats in this project first.",
      filedWorkFirst:
        "Move the Slack, email and other work filed in this project first.",
      defaultProjectRule:
        "Only a shared project you own can be the default, and only an administrator can choose it.",
      projectChanged:
        "This project changed in another window. Refresh and try again.",
      readReferences: "Could not read workspace references.",
      startChat: "Could not start this chat.",
      forkPreparing:
        "The fork is still preparing. Retry to recover the same chat.",
      slackDraftChanged:
        "This draft changed or the channel is no longer connected. Refresh the chat and try again.",
      slackDraftFailed: "Pantry could not update this draft. Try again.",
    },
    sideCase: {
      closed:
        "Someone already started or dismissed this side Case. Refresh the chat.",
      expired:
        "This proposal expired. Ask the agent again if the work still matters.",
      notFound: "This side Case is not available to you.",
      readOnly: "Your project role lets you view this chat only.",
      noModel:
        "Connect the workspace's AI in Integrations, then start the chat again.",
      capacity:
        "The new chat could not hold this brief. Start a chat and paste the brief.",
      failed: "The side Case did not start. Try again.",
    },
    parts: {
      removeFile: (name: string) => `Remove ${name}`,
      noFileLink: "No file link available",
      usedSources: (count: number) =>
        `Used ${count} source${count === 1 ? "" : "s"}`,
      responseFiles: "Response files",
      opensInNewTab: " (opens in a new tab)",
      option: (number: number) => `Option ${number}`,
      streamUnavailable: "The response stream is unavailable.",
      streamEndedEarly: "The response stream ended early.",
      streamOpenFailed: (status: number) =>
        `The response stream could not open (HTTP ${status}).`,
      kitchenCaptureFailed: (detail: string) =>
        `The Kitchen current view could not be captured: ${detail}`,
      kitchenTooLarge: "The Kitchen current view is too large to send.",
    },
    page: {
      aiAssistant: "AI assistant",
      collapseThreads: "Collapse threads",
      expandThreads: "Expand threads",
      conversationUnavailable: "The conversation is unavailable.",
      projectAccessChanged:
        "Project access changed. Unavailable shared content has been cleared.",
      savedConnectorUnavailable: "Could not open the saved connector.",
      checkConnectorSetup:
        "Check the current connector setup result. Explain any failure and help me continue, or tell me what I can do next if the connection is ready.",
      connectorCard: (name: string) => `${name} connector`,
      customConnector: "Custom connector",
      proposedAccess: "Proposed access",
      openingConnector: "Opening connector…",
      reviewRevision: "Review revision",
      connect: "Connect",
      apiKeyStaysOut: " Your API key stays out of chat.",
      messageAttachments: "Message attachments",
      openHistory: "Open history",
      closeChat: "Close chat",
      branchInNewChat: "Branch in new chat",
      inThisWorkspace: "In this workspace",
      branchDescription: "A new chat with the history up to this response.",
      chatHistory: "Chat history",
      loadingHistory: "Loading history…",
      adminOnly: "A workspace admin can use chat to connect apps.",
      openingChat: "Opening chat…",
      retryOpeningChat: "Retry opening chat",
      aiConversation: "AI conversation",
      sharedWithProject: "Shared with project",
      viewOnly: " · View only — start a private chat to work with this context",
      messages: "Messages",
      setUpChat: "Set up workspace chat",
      openIntegrations: "Open integrations",
      emptyTitle: "What would you like to do?",
      emptyDescription:
        "Describe what you need. I’ll help find the API, set up a secure connection, and use it with you.",
      connectAppPrompt: "Connect an app",
      connectApp: "Connect an app",
      shipmentsPrompt: "Connect EasyPost so I can see my latest shipments",
      shipments: "See my latest shipments",
      downloadStream: "Download saved response stream",
      interrupted:
        "This response was interrupted. Retry to continue from the saved conversation.",
      retryResponse: "Retry response",
      archivedChat: "Archived chat",
      archivedNotice:
        "This chat is archived. Restore it to continue the conversation.",
      draftUpdatedElsewhere: "Draft updated elsewhere",
      draftConflict:
        "This draft was updated elsewhere. Your local text is still here; refresh when you are ready to compare.",
      dismissDraftNotice: "Dismiss draft notice",
      connectYourApp: "Connect your app",
      continueInChat: "Continue in chat",
      threads: "Threads",
      resizeThreads: "Resize threads sidebar",
      searchChats: "Search chats",
      makeDefaultHint:
        "New work that names no project will be filed here. Work already filed stays where it is.",
      makeDefault: "Make default",
      newChatIn: (project: string) => `New chat in ${project}`,
      projectBrief: "Project brief",
      addBrief: "Add a brief to give these chats shared working context.",
      projectReferences: "Project references",
      noReferences:
        "No references added. Use Edit project in the sidebar to link saved runs or workspace records.",
      projectChats: "Project chats",
      startProjectChat:
        "Start a chat to work with this project’s brief and references.",
      defaultProjectFailed: "Could not change the default project.",
      projectChatFailed: "Could not start this project chat.",
    },
    composer: {
      label: "Message your AI",
      queuedMessages: "Queued messages",
      queued: (count: number) => `${count} queued`,
      sendsWhenDone: "Sends when this response ends",
      placeholder: "Ask anything…",
      attachedFiles: "Attached files",
      uploading: "Uploading attached files…",
      addFilesAndContext: "Add files and context",
      addContext: "Add context",
      kitchenFile: "Kitchen file",
      kitchenFileHint: "Run, request, recording or handoff for review",
      attachKitchenFile: "Attach Kitchen file",
      files: "Files",
      filesHint: "Documents, images, audio, video",
      attachFiles: "Attach files",
      connectedApps: "Connected apps",
      manageIntegrations: "Manage your integrations",
      chooseModel: "Choose model",
      reasoningEffort: "Reasoning effort",
      retryStopping: "Retry stopping response",
      stopping: "Stopping response",
      stop: "Stop response",
      queueMessage: "Queue message",
      sendMessage: "Send message",
      retryStop: "Retry stop",
      goalCommand: "Type /goal followed by what you want done.",
      shortenMessage: "Shorten the message before attaching a file.",
      kitchenFileFailed: "Unable to attach the Kitchen file.",
      conversationChanged: "The selected conversation changed.",
      draftNotSaved: "Your draft could not be saved. Try again.",
      readOnly: "This conversation is read-only.",
      inheritedQuestion: "Inherited question from the source chat.",
      continuedBelow: "Continued below in the conversation.",
      assistantBusy:
        "Wait until the assistant is ready to receive your answer.",
      stillSending: "Wait for the current message to finish sending.",
      connectAi: "Connect an AI before sending your answer.",
      restoreToWork: "Restore this chat to do the work here.",
      finishFirst:
        "Wait for the current answer to finish, then choose Do it here.",
      attachLimits: (files: number, fileMiB: number, totalMiB: number) =>
        `Attach up to ${files} non-empty files, ${fileMiB} MiB each and ${totalMiB} MiB total.`,
      usage: (input: string, output: string, total: string) =>
        `Usage · ${input} input · ${output} output · ${total} total`,
    },
    message: {
      steerHint: "Send this message now, into the running response",
      steerNow: (text: string) => `Steer now: ${text}`,
      steer: "Steer",
      removeQueuedHint: "Remove from the queue",
      removeQueued: (text: string) => `Remove from the queue: ${text}`,
      inheritedHistory: "Inherited history",
      branchOpened: "Opened a new branch",
      branchOpenedDetail:
        "This chat includes history through the selected response.",
      forkFailed:
        "Could not fork this response. Retry to recover the same chat.",
      chatBranches: "Chat branches",
      continuedFrom: "Continued from chat",
      proposedIn: (title: string) => `Proposed in ${title}`,
      proposedElsewhere: "Proposed in a chat that you cannot open",
      waitForResponse: "Wait for the current response to finish.",
      feedbackFailed: "Could not save feedback. Try again.",
      conversationChanged: "This conversation has changed.",
      regeneratePrompt:
        "Please revise your previous answer using the information already collected. Give me an alternative response without repeating any actions or changing external systems.",
      progressUpdate: "Progress update",
      activityUpdate: "Activity update",
      responseInProgress: "Assistant response in progress",
    },
  },
  ja: {
    somethingWentWrong: "問題が発生しました。もう一度お試しください。",
    tryAgain: "再試行",
    cancel: "キャンセル",
    save: "保存",
    saving: "保存しています…",
    loading: "読み込み中…",
    newChat: "新しいチャット",
    you: "あなた",
    assistant: "アシスタント",
    project: "プロジェクト",
    defaultProject: "既定のプロジェクト",
    editProject: "プロジェクトを編集",
    restoreChat: "チャットを復元",
    permanentlyDeleteChat: "チャットを完全に削除",
    brief: "概要",
    references: "参考資料",
    chats: "チャット",
    sources: "参照元",
    retry: "再試行",
    done: "完了",
    shareWithProject: "プロジェクトで共有",
    role: { viewer: "閲覧者", editor: "編集者", owner: "オーナー" },
    sharing: {
      readAudience: "移動先の共有相手を読み込めませんでした。",
      chooseShared: "共有プロジェクトを選んでください。",
      chooseChat: "先にチャットを選んでください。",
      chatUnavailable: "このチャットは利用できなくなりました。",
      savedNotRefreshed:
        "共有を保存しました。サイドバーの更新が完了しませんでした。このダイアログを閉じて更新してから、もう一度チャットを移動してください。",
      moveShared: "共有チャットを移動",
      chatVisibility: "チャットの公開範囲",
      loadingProjectMembers: "プロジェクトのメンバーを読み込み中…",
      whoCanSee: "このチャットを見られる人",
      keepPrivate: "非公開のままにする",
      keepPrivateHint:
        "プロジェクトのコンテキストを使います。このチャットを見られるのはあなただけです。",
      shareHint: "メンバーは、これまでの履歴と添付ファイルを見られます。",
      historyAvailable:
        "これまでの履歴と添付ファイルを、このプロジェクトのメンバーが見られるようになります。",
      projectMembers: "プロジェクトのメンバー",
      newMembersHint:
        "新しいメンバーも共有された履歴を見られます。一度見られた履歴は取り消せません。",
      movePrivately: "非公開のまま移動",
      sharingFailed: "共有が完了しませんでした。もう一度お試しください。",
      turnRunning:
        "ターンを実行中です。終わってから、このチャットを共有または移動してください。",
      historyForbidden:
        "一部の履歴や添付ファイルは、この相手と共有できません。このチャットは非公開のままにしてください。",
      shareConflict:
        "チャットか共有相手が変わりました。このダイアログを閉じて、移動をもう一度確認してください。",
      destinationGone:
        "この移動先は利用できなくなりました。更新して、もう一度お試しください。",
      shareRole: {
        viewer: "閲覧者 — 共有された作業を読む",
        editor: "編集者 — 共有された作業に参加する",
        owner: "オーナー — アクセスと削除を管理する",
      },
      accessNote:
        "メンバーは、概要、参考資料、共有チャットを読めます。ほかのチャットは非公開のままです。",
      readAccess: "プロジェクトのアクセスを読み込めませんでした。",
      choosePerson: "このプロジェクトを共有する相手を選んでください。",
      roleFor: (name) => `${name}の役割`,
      removeMember: (name) => `${name}を外す`,
      remove: "外す",
      manageAccessTo: (project) => `${project}のアクセスを管理`,
      sharedProject: "共有プロジェクト",
      shareProject: "プロジェクトを共有",
      projectAccess: "プロジェクトのアクセス",
      loadingMembers: "メンバーを読み込み中…",
      person: "相手",
      chooseTeamMember: "チームのメンバーを選択",
      access: "アクセス",
      addMember: "メンバーを追加",
      updateFailed:
        "プロジェクトのアクセスを更新できませんでした。もう一度お試しください。",
      lastOwner:
        "最後のオーナーを外すか変更する前に、別のオーナーを指定してください。",
      referenceUnavailable:
        "プロジェクトの参考資料の一部は、この相手と共有できません。このプロジェクトは非公開のままにしてください。",
      noPermission: "このプロジェクトを管理する権限がなくなりました。",
      accessChanged:
        "プロジェクトのアクセスが変わりました。このパネルを閉じて開き直してから、もう一度お試しください。",
    },
    signInAgain: {
      updateChat: "このチャットを更新するには、もう一度ログインしてください。",
      saveFeedback:
        "フィードバックを保存するには、もう一度ログインしてください。",
      saveDraft: "この下書きを保存するには、もう一度ログインしてください。",
      markRead: "チャットを既読にするには、もう一度ログインしてください。",
      stopResponse: "この回答を停止するには、もう一度ログインしてください。",
      answerRequest:
        "このリクエストに回答するには、もう一度ログインしてください。",
      continueConversation:
        "この会話を続けるには、もう一度ログインしてください。",
      changeProjects:
        "プロジェクトを変更するには、もう一度ログインしてください。",
      deleteChats: "チャットを削除するには、もう一度ログインしてください。",
      startProjectChat:
        "プロジェクトのチャットを始めるには、もう一度ログインしてください。",
      forkChat: "このチャットを分岐するには、もう一度ログインしてください。",
      changeGoal: "目標を変更するには、もう一度ログインしてください。",
      actOnDraft: "この下書きを操作するには、もう一度ログインしてください。",
      actOnChange: "この変更を操作するには、もう一度ログインしてください。",
      actOnSideCase:
        "このサイドケースを操作するには、もう一度ログインしてください。",
      shareChats: "チャットを共有するには、もう一度ログインしてください。",
      manageAccess:
        "プロジェクトのアクセスを管理するには、もう一度ログインしてください。",
    },
    request: {
      draftChanged: "この下書きは別のウィンドウで変更されました。",
      readConversation: "会話を読み込めませんでした。",
      readConnection: "AIの接続を読み込めませんでした。",
      readProjects: "チャットのプロジェクトを読み込めませんでした。",
      saveFeedback: "回答へのフィードバックを保存できませんでした。",
      saveDraft: "下書きを保存できませんでした。",
      unreadableResponse:
        "サーバーから読み取れないチャットの応答が返りました。更新して、保存された会話を確認してください。",
      interrupted: (status) =>
        `チャットのリクエストが中断されました（HTTP ${status}）。保存された会話を確認しています。準備ができたら回答を再試行してください。`,
      readResponse: "チャットの応答を読み込めませんでした。",
      noLongerAvailable:
        "このチャットは、あなたのアカウントでは利用できなくなりました。",
      loadFailed: (status, error) =>
        `チャットを読み込めませんでした（HTTP ${status}${error === null ? "" : `: ${error}`}）。もう一度お試しください。`,
      turnRunning:
        "ターンを実行中です。終わってから、このチャットを移動してください。",
      orderChanged:
        "チャットの並び順が別のウィンドウで変わりました。更新して、もう一度お試しください。",
      blockedWork:
        "このチャットには、失敗した回答か送信待ちのメッセージがあります。回答を再試行するか、送信待ちのメッセージを削除してから移動してください。",
      projectRequestFailed: (status) =>
        `プロジェクトのリクエストが完了しませんでした（HTTP ${status}）。更新して、もう一度お試しください。`,
      readProjectList: "プロジェクトを読み込めませんでした。",
      readProjectWork: "このプロジェクトの作業を読み込めませんでした。",
      moveNotAllowed:
        "この作業を移動できるのは、編集できる共有プロジェクトか、既定のプロジェクトだけです。",
      chatRunning:
        "このチャットは実行中です。回答が終わってから移動してください。",
      workChanged:
        "この作業は別のウィンドウで変更されたため、移動しませんでした。",
      defaultProjectDelete:
        "これは既定のプロジェクトです。削除する前に、別のプロジェクトを既定にしてください。",
      sharedChatsFirst:
        "先に、このプロジェクトの共有チャットを移動するか削除してください。",
      filedWorkFirst:
        "先に、このプロジェクトに入っている Slack、メール、その他の作業を移動してください。",
      defaultProjectRule:
        "既定にできるのは、あなたがオーナーの共有プロジェクトだけです。選べるのは管理者だけです。",
      projectChanged:
        "このプロジェクトは別のウィンドウで変更されました。更新して、もう一度お試しください。",
      readReferences: "ワークスペースの参考資料を読み込めませんでした。",
      startChat: "このチャットを開始できませんでした。",
      forkPreparing:
        "分岐を準備中です。再試行すると、同じチャットを復元します。",
      slackDraftChanged:
        "この下書きが変更されたか、チャンネルの接続が切れました。チャットを更新して、もう一度お試しください。",
      slackDraftFailed:
        "Pantry はこの下書きを更新できませんでした。もう一度お試しください。",
    },
    sideCase: {
      closed:
        "このサイドケースは、すでにほかの人が開始したか閉じました。チャットを更新してください。",
      expired:
        "この提案は期限が切れました。まだ必要な作業であれば、エージェントにもう一度頼んでください。",
      notFound: "このサイドケースは、あなたには利用できません。",
      readOnly: "あなたのプロジェクトの役割では、このチャットは閲覧のみです。",
      noModel:
        "「連携」でワークスペースのAIを接続してから、もう一度チャットを開始してください。",
      capacity:
        "新しいチャットにこの概要が入りきりませんでした。チャットを開始して、概要を貼り付けてください。",
      failed: "サイドケースを開始できませんでした。もう一度お試しください。",
    },
    parts: {
      removeFile: (name) => `${name}を削除`,
      noFileLink: "ファイルのリンクがありません",
      usedSources: (count) => `${count}件の参照元を使用`,
      responseFiles: "回答のファイル",
      opensInNewTab: "（新しいタブで開きます）",
      option: (number) => `選択肢 ${number}`,
      streamUnavailable: "回答のストリームを利用できません。",
      streamEndedEarly: "回答のストリームが途中で終わりました。",
      streamOpenFailed: (status) =>
        `回答のストリームを開けませんでした（HTTP ${status}）。`,
      kitchenCaptureFailed: (detail) =>
        `キッチンの現在の画面を取得できませんでした: ${detail}`,
      kitchenTooLarge: "キッチンの現在の画面が大きすぎるため、送信できません。",
    },
    page: {
      aiAssistant: "AIアシスタント",
      collapseThreads: "スレッド一覧を閉じる",
      expandThreads: "スレッド一覧を開く",
      conversationUnavailable: "この会話は利用できません。",
      projectAccessChanged:
        "プロジェクトへのアクセスが変わりました。表示できなくなった共有の内容を消去しました。",
      savedConnectorUnavailable: "保存したコネクタを開けませんでした。",
      checkConnectorSetup:
        "コネクタの設定結果を確認してください。失敗があれば理由を説明して、続けられるように手伝ってください。接続の準備ができていれば、次にできることを教えてください。",
      connectorCard: (name) => `${name} コネクタ`,
      customConnector: "カスタムコネクタ",
      proposedAccess: "提案されたアクセス",
      openingConnector: "コネクタを開いています…",
      reviewRevision: "変更内容を確認",
      connect: "接続",
      apiKeyStaysOut: " APIキーはチャットに入りません。",
      messageAttachments: "メッセージの添付ファイル",
      openHistory: "履歴を開く",
      closeChat: "チャットを閉じる",
      branchInNewChat: "新しいチャットで分岐",
      inThisWorkspace: "このワークスペースで",
      branchDescription: "この回答までの履歴を持つ新しいチャットです。",
      chatHistory: "チャット履歴",
      loadingHistory: "履歴を読み込み中…",
      adminOnly:
        "チャットでアプリを接続できるのは、ワークスペースの管理者です。",
      openingChat: "チャットを開いています…",
      retryOpeningChat: "チャットをもう一度開く",
      aiConversation: "AIとの会話",
      sharedWithProject: "プロジェクトで共有中",
      viewOnly:
        " · 閲覧のみ。この内容で作業するには、非公開のチャットを始めてください",
      messages: "メッセージ",
      setUpChat: "ワークスペースのチャットを設定",
      openIntegrations: "連携を開く",
      emptyTitle: "何をしますか？",
      emptyDescription:
        "必要なことを説明してください。APIを探し、安全な接続を設定して、一緒に使います。",
      connectAppPrompt: "アプリを接続したい",
      connectApp: "アプリを接続",
      shipmentsPrompt:
        "EasyPost を接続して、最新の配送を見られるようにしてください",
      shipments: "最新の配送を見る",
      downloadStream: "保存した回答ストリームをダウンロード",
      interrupted:
        "この回答は中断されました。再試行すると、保存された会話から続けます。",
      retryResponse: "回答を再試行",
      archivedChat: "アーカイブ済みのチャット",
      archivedNotice:
        "このチャットはアーカイブ済みです。会話を続けるには復元してください。",
      draftUpdatedElsewhere: "下書きが別の場所で更新されました",
      draftConflict:
        "この下書きは別の場所で更新されました。この画面の文章はそのまま残っています。比べる準備ができたら更新してください。",
      dismissDraftNotice: "下書きの通知を閉じる",
      connectYourApp: "アプリを接続",
      continueInChat: "チャットで続ける",
      threads: "スレッド",
      resizeThreads: "スレッドのサイドバーの幅を変更",
      searchChats: "チャットを検索",
      makeDefaultHint:
        "プロジェクトを指定しない新しい作業はここに入ります。すでに入っている作業は移動しません。",
      makeDefault: "既定にする",
      newChatIn: (project) => `${project}で新しいチャット`,
      projectBrief: "プロジェクトの概要",
      addBrief:
        "概要を追加すると、これらのチャットで作業の前提を共有できます。",
      projectReferences: "プロジェクトの参考資料",
      noReferences:
        "参考資料はまだありません。サイドバーの「プロジェクトを編集」で、保存した実行やワークスペースの記録をリンクしてください。",
      projectChats: "プロジェクトのチャット",
      startProjectChat:
        "チャットを始めると、このプロジェクトの概要と参考資料を使って作業できます。",
      defaultProjectFailed: "既定のプロジェクトを変更できませんでした。",
      projectChatFailed: "このプロジェクトのチャットを開始できませんでした。",
    },
    composer: {
      label: "AIへのメッセージ",
      queuedMessages: "送信待ちのメッセージ",
      queued: (count) => `送信待ち ${count}件`,
      sendsWhenDone: "この回答が終わると送信します",
      placeholder: "何でも聞いてください…",
      attachedFiles: "添付ファイル",
      uploading: "添付ファイルをアップロードしています…",
      addFilesAndContext: "ファイルとコンテキストを追加",
      addContext: "コンテキストを追加",
      kitchenFile: "キッチンのファイル",
      kitchenFileHint: "確認用の実行、依頼、記録、引き継ぎ",
      attachKitchenFile: "キッチンのファイルを添付",
      files: "ファイル",
      filesHint: "文書、画像、音声、動画",
      attachFiles: "ファイルを添付",
      connectedApps: "接続済みのアプリ",
      manageIntegrations: "連携を管理",
      chooseModel: "モデルを選択",
      reasoningEffort: "推論の深さ",
      retryStopping: "回答の停止を再試行",
      stopping: "回答を停止しています",
      stop: "回答を停止",
      queueMessage: "メッセージを送信待ちに追加",
      sendMessage: "メッセージを送信",
      retryStop: "停止を再試行",
      goalCommand: "/goal に続けて、やってほしいことを入力してください。",
      shortenMessage: "ファイルを添付する前に、メッセージを短くしてください。",
      kitchenFileFailed: "キッチンのファイルを添付できませんでした。",
      conversationChanged: "選んだ会話が変わりました。",
      draftNotSaved: "下書きを保存できませんでした。もう一度お試しください。",
      readOnly: "この会話は閲覧のみです。",
      inheritedQuestion: "元のチャットから引き継いだ質問です。",
      continuedBelow: "この先の会話で続いています。",
      assistantBusy:
        "アシスタントが回答を受け取れるようになるまでお待ちください。",
      stillSending: "現在のメッセージの送信が終わるまでお待ちください。",
      connectAi: "回答を送る前にAIを接続してください。",
      restoreToWork: "ここで作業するには、このチャットを復元してください。",
      finishFirst: "現在の回答が終わってから「ここで実行」を選んでください。",
      attachLimits: (files, fileMiB, totalMiB) =>
        `添付できるのは空でないファイル${files}件までです。1件${fileMiB} MiB、合計${totalMiB} MiB までです。`,
      usage: (input, output, total) =>
        `使用量 · 入力 ${input} · 出力 ${output} · 合計 ${total}`,
    },
    message: {
      steerHint: "実行中の回答に、このメッセージを今すぐ送ります",
      steerNow: (text) => `今すぐ送信: ${text}`,
      steer: "今すぐ送信",
      removeQueuedHint: "送信待ちから削除",
      removeQueued: (text) => `送信待ちから削除: ${text}`,
      inheritedHistory: "引き継いだ履歴",
      branchOpened: "新しい分岐を開きました",
      branchOpenedDetail:
        "このチャットには、選んだ回答までの履歴が含まれます。",
      forkFailed:
        "この回答から分岐できませんでした。再試行すると、同じチャットを復元します。",
      chatBranches: "チャットの分岐",
      continuedFrom: "元のチャットから続く",
      proposedIn: (title) => `${title}で提案`,
      proposedElsewhere: "開けないチャットで提案されました",
      waitForResponse: "現在の回答が終わるまでお待ちください。",
      feedbackFailed:
        "フィードバックを保存できませんでした。もう一度お試しください。",
      conversationChanged: "この会話は変更されました。",
      regeneratePrompt:
        "これまでに集めた情報を使って、前の回答を見直してください。操作を繰り返したり、外部のシステムを変更したりせずに、別の回答をください。",
      progressUpdate: "進捗の更新",
      activityUpdate: "アクティビティの更新",
      responseInProgress: "作成中のアシスタントの回答",
    },
  },
});

export type ChatText = (typeof CHAT_MESSAGES)["en"];

/** The chat text in the Portal's language, for code outside a component. */
export function chatText(): ChatText {
  return CHAT_MESSAGES[portalLanguage()];
}
