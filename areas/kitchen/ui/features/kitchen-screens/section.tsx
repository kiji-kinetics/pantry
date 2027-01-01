import { isScreenCode } from "@kiji-kinetics/control-api/portal/screen-pairing";
import {
  KITCHEN_SCREEN_ADDRESS,
  type KitchenScreensView,
} from "@kiji-kinetics/control-api/portal/kitchen-screens";
import { operationRefusalWords } from "@kiji-kinetics/control/portal/operation-client";
import { defineMessages } from "@kiji-kinetics/std/language";
import { CopyValue } from "@kiji-kinetics/ui/copy-value";
import { formatMediumDate } from "@kiji-kinetics/ui/formatting";
import {
  Button,
  ConfirmInPlace,
  useLatestRead,
  useMutation,
} from "@kiji-kinetics/ui/index";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { SettingsCard, SettingsRow } from "@kiji-kinetics/ui/settings-card";
import { SettingsSection } from "@kiji-kinetics/ui/settings-section";
import React from "react";
import {
  changeKitchenScreens,
  readKitchenScreens,
  type KitchenScreensChange,
} from "./requests";
import "./kitchen-screens.css";

const MESSAGES = defineMessages({
  en: {
    title: "Kitchen screens",
    loading: "Loading the kitchen screens",
    notLoaded: "The kitchen screens could not be loaded.",
    notSaved: "This change could not be saved. Try again.",
    pairTitle: "Pair a tablet for the kitchen wall",
    pairNote:
      "Nobody signs in on it. Each person in the kitchen can answer the baking decisions there, with your permission. It shows no sales, customers, chats or books.",
    address: "Open this address on the tablet. It shows a code.",
    mac: "To give commands by voice on a shop Mac, run this command on the Mac. It shows a code too. The Mac has no screen page: it listens and it speaks.",
    code: "Code",
    name: "Name of the screen",
    namePlaceholder: "Oven wall",
    pair: "Pair",
    adminPairs: "An owner or admin can pair a tablet for the kitchen wall.",
    paired: (person: string, day: string) =>
      person === "" ? `Paired on ${day}.` : `Paired by ${person} on ${day}.`,
    until: (day: string) => `Without use it signs out on ${day}.`,
    remove: "Remove",
    question: (name: string) => `Remove ${name}?`,
    consequence: "The tablet or Mac then knows nothing of the shop.",
    sentences: (parts: readonly string[]) => parts.join(" "),
  },
  ja: {
    title: "キッチンの画面",
    loading: "キッチンの画面を読み込んでいます",
    notLoaded: "キッチンの画面を読み込めませんでした。",
    notSaved: "変更を保存できませんでした。もう一度お試しください。",
    pairTitle: "キッチンの壁のタブレットをペアリング",
    pairNote:
      "この画面には誰もサインインしません。キッチンにいる全員が、あなたの権限で製造の判断に答えられます。売上、お客様、チャット、帳簿は表示されません。",
    address: "タブレットでこのアドレスを開くと、コードが表示されます。",
    mac: "店舗のMacで音声コマンドを使うには、Macでこのコマンドを実行してください。同じようにコードが表示されます。Macには画面はなく、声を聞いて声で答えます。",
    code: "コード",
    name: "画面の名前",
    namePlaceholder: "オーブン前",
    pair: "ペアリング",
    adminPairs:
      "キッチンの壁のタブレットは、オーナーか管理者がペアリングできます。",
    paired: (person, day) =>
      person === ""
        ? `${day}にペアリング。`
        : `${person}さんが${day}にペアリング。`,
    until: (day) => `使わないと${day}にサインアウトします。`,
    remove: "削除",
    question: (name) => `${name}を削除しますか？`,
    consequence:
      "削除すると、そのタブレットやMacでは店の情報を使えなくなります。",
    sentences: (parts) => parts.join(""),
  },
});

type Screen = KitchenScreensView["screens"][number];
type Change = ReturnType<
  typeof useMutation<string, KitchenScreensChange, void>
>;

const PAIR = "pair";
const MAC_COMMAND = "~/.pantry-voice/bin/pantry-voice listen";

export function KitchenScreensSection(
  props: Readonly<{ organisationId: string }>,
): React.ReactNode {
  const { organisationId } = props;
  const messages = useMessages(MESSAGES);
  const latest = useLatestRead(
    React.useCallback(
      (signal: AbortSignal) => readKitchenScreens(organisationId, signal),
      [organisationId],
    ),
  );
  const change = useMutation(
    (asked: KitchenScreensChange, idempotencyKey: string) =>
      changeKitchenScreens(organisationId, asked, idempotencyKey),
    latest.reload,
  );
  return (
    <SettingsSection
      title={messages.title}
      loading={messages.loading}
      notLoaded={messages.notLoaded}
      latest={latest}
    >
      {({ mayManage, screens }) =>
        !mayManage && screens.length === 0 ? (
          <p className="pantry-settings-muted">{messages.adminPairs}</p>
        ) : (
          <SettingsCard>
            {screens.map((screen) => (
              <PairedScreen
                key={screen.screenId}
                screen={screen}
                mayRemove={mayManage}
                change={change}
              />
            ))}
            {mayManage ? <PairForm change={change} /> : null}
          </SettingsCard>
        )
      }
    </SettingsSection>
  );
}

function PairForm(props: Readonly<{ change: Change }>): React.ReactNode {
  const { change } = props;
  const messages = useMessages(MESSAGES);
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const asked = { code: code.trim().toUpperCase(), name: name.trim() };
  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const end = await change.run(PAIR, { kind: "pair", ...asked });
    if (end.kind !== "done") return;
    setCode("");
    setName("");
  };
  return (
    <SettingsRow
      title={messages.pairTitle}
      titleId="kitchen-screens-pair"
      description={messages.pairNote}
      control={null}
    >
      <p>{messages.address}</p>
      <CopyValue value={`${window.location.origin}${KITCHEN_SCREEN_ADDRESS}`} />
      <p>{messages.mac}</p>
      <CopyValue value={MAC_COMMAND} />
      <form
        className="inline-form kitchen-screens-pair"
        aria-labelledby="kitchen-screens-pair"
        onSubmit={(event) => void submit(event)}
      >
        <label>
          <span>{messages.code}</span>
          <input
            className="kitchen-screens-code"
            value={code}
            maxLength={6}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            onChange={(event) => setCode(event.target.value)}
          />
        </label>
        <label>
          <span>{messages.name}</span>
          <input
            value={name}
            maxLength={80}
            placeholder={messages.namePlaceholder}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <Button
          type="submit"
          variant="primary"
          disabled={
            change.state(PAIR).kind === "running" ||
            !isScreenCode(asked.code) ||
            asked.name === ""
          }
        >
          {messages.pair}
        </Button>
      </form>
      <NotSaved change={change} of={PAIR} />
    </SettingsRow>
  );
}

function PairedScreen(
  props: Readonly<{ screen: Screen; mayRemove: boolean; change: Change }>,
): React.ReactNode {
  const { screen, change } = props;
  const { screenId, name } = screen;
  const [asked, setAsked] = React.useState(false);
  const messages = useMessages(MESSAGES);
  return (
    <SettingsRow
      title={name}
      titleId={`kitchen-screen-${screenId}`}
      description={messages.sentences([
        messages.paired(
          screen.pairedBy,
          formatMediumDate(Date.parse(screen.pairedAt)),
        ),
        messages.until(formatMediumDate(Date.parse(screen.signedInUntil))),
      ])}
      control={
        asked || !props.mayRemove ? null : (
          <Button onClick={() => setAsked(true)}>{messages.remove}</Button>
        )
      }
    >
      <ConfirmInPlace
        label={messages.remove}
        question={messages.question(name)}
        consequence={messages.consequence}
        confirmLabel={messages.remove}
        confirming={asked}
        onCancel={() => setAsked(false)}
        busy={change.state(screenId).kind === "running"}
        onConfirm={async () => {
          await change.run(screenId, { kind: "remove", screenId });
        }}
      />
      <NotSaved change={change} of={screenId} />
    </SettingsRow>
  );
}

function NotSaved(
  props: Readonly<{ change: Change; of: string }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const language = useLanguage();
  const state = props.change.state(props.of);
  return state.kind === "failed" ? (
    <p className="error-text" role="alert">
      {operationRefusalWords(state.error)?.[language] ?? messages.notSaved}
    </p>
  ) : null;
}
