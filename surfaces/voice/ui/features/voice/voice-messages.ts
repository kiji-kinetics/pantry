import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/** The key that a person holds to talk: Right Option on a Mac, else Right Alt. */
export type VoiceTalkKey = "right_option" | "right_alt";

/** What one speech engine heard on this device in the last days. */
type HeardTotal = Readonly<{
  engine: string;
  onShopMac: boolean;
  commands: number;
  noise: number;
}>;

/**
 * The text of voice control that a person reads (Plan 101). The spoken
 * sentences stay English: the answer voice and the wake phrase are English
 * only (VOX-01, "Japanese. Not built.").
 */
export const VOICE_MESSAGES = defineMessages({
  en: {
    voiceControl: "Voice control",
    talkKey: {
      right_option: "Right Option",
      right_alt: "Right Alt",
    } satisfies Record<VoiceTalkKey, string>,
    tapToStartVoice: "Tap to start voice",
    tapToStart: "Tap to start voice control",
    markListening: "Voice control is listening. Open voice control",
    markStopped: "Voice control stopped. Open voice control to see why",
    headerListening: "Voice control is listening",
    approvalBefore: (wakePhrase: string) => `Or say "${wakePhrase}", then `,
    approvalAfter: "",
    starting: "Starting voice control…",
    listeningHold: "Listening. Release to send.",
    listening: "Listening",
    transcribing: "Transcribing…",
    otherTab: "Voice control is on in another tab",
    allowMicrophone: "Allow the microphone to use voice control",
    offForWorkspace: "Voice control is off for this workspace",
    failed: "Voice control stopped. Open it to try again.",
    onSay: (wakePhrase: string, key: string | null) =>
      key === null
        ? `Voice control is on. Say "${wakePhrase}".`
        : `Voice control is on. Say "${wakePhrase}" or hold ${key}.`,
    spokenCommand: (onShopMac: boolean, engine: string | null) => {
      const where = onShopMac
        ? "Spoken command, transcribed on the shop Mac"
        : "Spoken command, transcribed in the cloud";
      return engine === null ? where : `${where} by ${engine}`;
    },
    cloud: "Cloud",
    cloudChosen:
      "You chose the cloud for this device. Each command goes to Workers AI.",
    cloudFallback:
      "The next command goes to the cloud, because the Mac in the shop does not answer.",
    onShopMac: "On. Commands go to the Mac in the shop.",
    onCloud: "On. Commands go to the transcription service in the cloud.",
    onNeedsTap: "On. The browser needs one tap to start.",
    stopped: "Voice control stopped.",
    defaultMicrophone: "Default microphone",
    microphoneNumber: (number: number) => `Microphone ${number}`,
    lead: (wakePhrase: string, key: string | null) =>
      `${
        key === null
          ? `Say "${wakePhrase}", then your command.`
          : `Say "${wakePhrase}", then your command. Or hold ${key}, speak and release. This works while this page is in front.`
      } Voice control takes English commands.`,
    termsFold: "How voice control handles audio",
    microphone: "Microphone",
    turnOff: "Turn off",
    turnOn: "Turn on",
    start: "Start",
    tryAgain: "Try again",
    dayNote: (wakes: number, nearWakes: number, holds: number) =>
      `Today on this device: wake phrase heard ${wakes}, almost heard ${nearWakes}, key holds ${holds}.`,
    weekNote: (days: number, totals: readonly HeardTotal[]) =>
      `Last ${days} days on this device: ${totals
        .map(
          (total) =>
            `${total.engine} ${total.onShopMac ? "on the shop Mac" : "in the cloud"}: ` +
            `${total.commands} ${total.commands === 1 ? "command" : "commands"}, ${total.noise} dropped as noise`,
        )
        .join("; ")}.`,
    shopMac: "Shop Mac",
    transcription: "Transcription",
    hostCloud: (cloud: string) =>
      `${cloud} on Workers AI transcribes each command. This device sends nothing to the shop Mac.`,
    hostMac: (engine: string, cloud: string) =>
      `The shop Mac transcribes with ${engine}. If it does not answer, ${cloud} on Workers AI transcribes the command.`,
    hostNoMac: (cloud: string) =>
      `No shop Mac is added, so ${cloud} on Workers AI transcribes each command.`,
    hostMacUnknown: (cloud: string) =>
      `The shop Mac transcribes. If it does not answer, ${cloud} on Workers AI transcribes the command.`,
    termMicrophone:
      "The microphone stays open while voice control is on. Audio stays on this device until you say the wake phrase or hold the talk key.",
    termCloud:
      "A command's audio goes to the transcription service in the cloud, and it can be processed outside the country. The browser reads the answer aloud.",
    termMac:
      "A command's audio goes to the Mac in the shop. If the Mac does not answer, the audio goes to the transcription service in the cloud, and it can be processed outside the country. The text of a spoken answer also goes to the Mac, which reads it aloud and keeps nothing.",
    termNoAudio:
      "Kiji keeps no audio. The chat shows the text that the agent received.",
    termDevice:
      "This setting is for you on this device. Voice control downloads about 17 MB of files to this device, and turning it off deletes them.",
    installDownload: (engine: string, gigabytes: string, licence: string) =>
      `After that, it downloads the ${engine} speech model and the answer voice (${gigabytes} GB, ${licence} and Apache-2.0 licences).`,
    waitingForInstall: "Waiting for the install",
    installedNoAnswer: "Installed. No answer yet.",
    noAnswer: "Does not answer",
    downloads: (engine: string) => `Downloads ${engine}`,
    waitingFor: (engine: string) => `Waiting for ${engine}`,
    readyChanging: (engine: string, next: string) =>
      `Ready with ${engine}. Downloads ${next}.`,
    ready: (engine: string) => `Ready with ${engine}`,
    noNameZone:
      "This deployment has no voice name zone yet. Every command uses the transcription service.",
    macNotAdded: "The Mac could not be added. Try again.",
    macNotRevoked: "The Mac could not be revoked. Try again.",
    engineNotChanged: "The speech engine could not be changed. Try again.",
    macCount: (count: number) => `${count} Macs. `,
    notAdded: "Not added",
    backToVoiceControl: "Back to voice control",
    closeVoiceControl: "Close voice control",
    shopMacLead:
      "A Mac with Apple silicon in the shop transcribes each command, so the audio stays in the shop. If there is no Mac, each command uses the transcription service.",
    addShopMac: "Add a shop Mac",
    managersOnly: "Only owners and admins see this page.",
    remove: "Remove",
    revoke: "Revoke",
    installOnce:
      "The install command shows one time and works for a short time. If you do not have it, remove this Mac and add it again.",
    revokeWarning:
      "This Mac stops answering within about one minute. It deletes its model, certificate and credential within about five minutes. To use it again, add it again.",
    keepMac: "Keep this Mac",
    revokeMac: "Revoke this Mac",
    speechEngine: "Speech engine",
    engineChange: (
      chosen: string,
      gigabytes: string,
      licence: string,
      memory: string,
      running: string,
    ) =>
      `The Mac downloads ${chosen} (${gigabytes}, ${licence} licence) and then changes to it. It uses ${memory} of memory. Until then, it uses ${running}.`,
    installSteps: (until: string, download: string) =>
      `Run this command in Terminal on the Mac before ${until}. It downloads about 0.7 GB now. ${download} It also accepts the Let's Encrypt subscriber agreement for the Mac's certificate.`,
    copied: "Copied",
    copyCommand: "Copy command",
    copyFailed:
      "The browser did not copy the command. Select the command and copy it.",
    askManager:
      "Ask an owner or admin of this workspace to allow voice control.",
    checkAgain: "Check again",
    close: "Close",
    accessTitle: "Voice control would like to transcribe spoken commands",
    accessOff: "Voice control is off for this workspace.",
    accessOffExpected:
      "Voice control is off for this workspace. Only allow this if you expected this request.",
    accessListHeading: "This will allow:",
    capability: "Transcribe spoken commands",
    capabilityDescription:
      "Owners and admins can give the chat agent commands by voice.",
    accessFootnoteBefore: "Applies to the whole workspace. Turn it off in ",
    accessFootnoteAfter: ".",
  },
  ja: {
    voiceControl: "音声操作",
    talkKey: {
      right_option: "右Option",
      right_alt: "右Alt",
    },
    tapToStartVoice: "タップして音声操作を開始",
    tapToStart: "タップして音声操作を開始",
    markListening: "音声操作が聞き取り中です。音声操作を開く",
    markStopped: "音声操作が停止しました。音声操作を開いて理由を確認",
    headerListening: "音声操作が聞き取り中です",
    approvalBefore: (wakePhrase) => `または「${wakePhrase}」に続けて`,
    approvalAfter: "と言ってください",
    starting: "音声操作を開始しています…",
    listeningHold: "聞き取り中。離すと送信します。",
    listening: "聞き取り中",
    transcribing: "文字に起こしています…",
    otherTab: "別のタブで音声操作がオンになっています",
    allowMicrophone: "音声操作を使うには、マイクを許可してください",
    offForWorkspace: "このワークスペースでは音声操作がオフです",
    failed: "音声操作が停止しました。開いてもう一度お試しください。",
    onSay: (wakePhrase, key) =>
      key === null
        ? `音声操作はオンです。「${wakePhrase}」と話しかけてください。`
        : `音声操作はオンです。「${wakePhrase}」と話しかけるか、${key}キーを押し続けてください。`,
    spokenCommand: (onShopMac, engine) => {
      const where = onShopMac ? "店舗の Mac" : "クラウド";
      return engine === null
        ? `音声コマンド（${where}で文字起こし）`
        : `音声コマンド（${where}で ${engine} が文字起こし）`;
    },
    cloud: "クラウド",
    cloudChosen:
      "この端末ではクラウドを選んでいます。各コマンドは Workers AI に送られます。",
    cloudFallback:
      "店舗の Mac が応答しないため、次のコマンドはクラウドに送られます。",
    onShopMac: "オン。コマンドは店舗の Mac に送られます。",
    onCloud: "オン。コマンドはクラウドの文字起こしサービスに送られます。",
    onNeedsTap: "オン。開始するには、ブラウザーを一度タップしてください。",
    stopped: "音声操作が停止しました。",
    defaultMicrophone: "標準のマイク",
    microphoneNumber: (number) => `マイク ${number}`,
    lead: (wakePhrase, key) =>
      `${
        key === null
          ? `「${wakePhrase}」と話しかけてから、コマンドを話してください。`
          : `「${wakePhrase}」と話しかけてから、コマンドを話してください。または${key}キーを押しながら話し、話し終えたら離してください。このページが前面にあるときに使えます。`
      }音声操作は英語のコマンドに対応しています。`,
    termsFold: "音声操作での音声の扱い",
    microphone: "マイク",
    turnOff: "オフにする",
    turnOn: "オンにする",
    start: "開始",
    tryAgain: "再試行",
    dayNote: (wakes, nearWakes, holds) =>
      `この端末での今日の記録: ウェイクワードの検出 ${wakes}回、検出まであと少し ${nearWakes}回、キーの長押し ${holds}回。`,
    weekNote: (days, totals) =>
      `この端末での過去${days}日間: ${totals
        .map(
          (total) =>
            `${total.engine}（${total.onShopMac ? "店舗の Mac" : "クラウド"}）: コマンド${total.commands}件、雑音として除外${total.noise}件`,
        )
        .join("／")}。`,
    shopMac: "店舗の Mac",
    transcription: "文字起こし",
    hostCloud: (cloud) =>
      `Workers AI の ${cloud} が各コマンドを文字に起こします。この端末から店舗の Mac には何も送りません。`,
    hostMac: (engine, cloud) =>
      `店舗の Mac が ${engine} で文字に起こします。Mac が応答しない場合は、Workers AI の ${cloud} が文字に起こします。`,
    hostNoMac: (cloud) =>
      `店舗の Mac が追加されていないため、Workers AI の ${cloud} が各コマンドを文字に起こします。`,
    hostMacUnknown: (cloud) =>
      `店舗の Mac が文字に起こします。Mac が応答しない場合は、Workers AI の ${cloud} が文字に起こします。`,
    termMicrophone:
      "音声操作がオンの間、マイクは開いたままです。ウェイクワードを話すか、話すためのキーを押し続けるまで、音声はこの端末の外に出ません。",
    termCloud:
      "コマンドの音声はクラウドの文字起こしサービスに送られ、国外で処理されることがあります。回答はブラウザーが読み上げます。",
    termMac:
      "コマンドの音声は店舗の Mac に送られます。Mac が応答しない場合は、クラウドの文字起こしサービスに送られ、国外で処理されることがあります。読み上げる回答の文章も Mac に送られます。Mac は読み上げたあと、何も保存しません。",
    termNoAudio:
      "Kiji は音声を保存しません。エージェントが受け取った文章はチャットに表示されます。",
    termDevice:
      "この設定は、この端末のあなたにだけ適用されます。音声操作はこの端末に約17 MBのファイルをダウンロードします。オフにすると、ファイルは削除されます。",
    installDownload: (engine, gigabytes, licence) =>
      `その後、${engine} の音声認識モデルと回答用の音声（${gigabytes} GB、${licence} と Apache-2.0 のライセンス）をダウンロードします。`,
    waitingForInstall: "インストール待ち",
    installedNoAnswer: "インストール済み。まだ応答がありません。",
    noAnswer: "応答なし",
    downloads: (engine) => `${engine} をダウンロード中`,
    waitingFor: (engine) => `${engine} を待っています`,
    readyChanging: (engine, next) =>
      `${engine} で使えます。${next} をダウンロード中です。`,
    ready: (engine) => `${engine} で使えます`,
    noNameZone:
      "このデプロイには音声用のネームゾーンがまだありません。すべてのコマンドは文字起こしサービスを使います。",
    macNotAdded: "Mac を追加できませんでした。もう一度お試しください。",
    macNotRevoked: "Mac の登録を解除できませんでした。もう一度お試しください。",
    engineNotChanged:
      "音声認識エンジンを変更できませんでした。もう一度お試しください。",
    macCount: (count) => `Mac ${count}台。`,
    notAdded: "未追加",
    backToVoiceControl: "音声操作に戻る",
    closeVoiceControl: "音声操作を閉じる",
    shopMacLead:
      "店舗にある Apple シリコン搭載の Mac が各コマンドを文字に起こすため、音声は店舗の外に出ません。Mac がない場合、各コマンドは文字起こしサービスを使います。",
    addShopMac: "店舗の Mac を追加",
    managersOnly: "このページはオーナーと管理者だけに表示されます。",
    remove: "削除",
    revoke: "登録解除",
    installOnce:
      "インストールコマンドは一度だけ表示され、短い時間だけ使えます。コマンドがない場合は、この Mac を削除してもう一度追加してください。",
    revokeWarning:
      "この Mac は約1分以内に応答を停止し、約5分以内にモデル、証明書、認証情報を削除します。もう一度使うには、再度追加してください。",
    keepMac: "この Mac を残す",
    revokeMac: "この Mac の登録を解除",
    speechEngine: "音声認識エンジン",
    engineChange: (chosen, gigabytes, licence, memory, running) =>
      `Mac は ${chosen}（${gigabytes}、${licence} ライセンス）をダウンロードしてから切り替えます。メモリを ${memory} 使います。それまでは ${running} を使います。`,
    installSteps: (until, download) =>
      `${until}までに、Mac のターミナルでこのコマンドを実行してください。まず約0.7 GBをダウンロードします。${download}また、Mac の証明書のために Let's Encrypt の利用規約（Subscriber Agreement）に同意します。`,
    copied: "コピーしました",
    copyCommand: "コマンドをコピー",
    copyFailed:
      "ブラウザーがコマンドをコピーできませんでした。コマンドを選択してコピーしてください。",
    askManager:
      "このワークスペースのオーナーまたは管理者に、音声操作の許可を依頼してください。",
    checkAgain: "もう一度確認",
    close: "閉じる",
    accessTitle: "音声操作が、話したコマンドの文字起こしの許可を求めています",
    accessOff: "このワークスペースでは音声操作がオフです。",
    accessOffExpected:
      "このワークスペースでは音声操作がオフです。このリクエストに心当たりがある場合だけ許可してください。",
    accessListHeading: "許可される内容:",
    capability: "話したコマンドの文字起こし",
    capabilityDescription:
      "オーナーと管理者が、チャットのエージェントに音声でコマンドを出せます。",
    accessFootnoteBefore: "ワークスペース全体に適用されます。",
    accessFootnoteAfter: "でオフにできます。",
  },
});

export type VoiceMessages = (typeof VOICE_MESSAGES)["en"];

/** The voice text in the Portal's language, for code outside a component. */
export function voiceMessages(): VoiceMessages {
  return VOICE_MESSAGES[portalLanguage()];
}
