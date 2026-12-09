import React from "react";
import {
  MENU_HOUR_DAYS,
  type GoogleProfileDayHours,
  type GoogleProfileSpecialDay,
  type GoogleProfileDifference,
  type GoogleProfilePage,
  type GoogleProfileState,
  type GoogleProfileWeekHours,
} from "@kiji-kinetics/control-api";
import { defineMessages } from "@kiji-kinetics/std/language";
import {
  Button,
  ConfirmInPlace,
  useLatestRead,
  useMutation,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { Select } from "@kiji-kinetics/ui/select";
import { formatBoardTime } from "../menu-boards/menu-board-messages";
import {
  changeGoogleProfile,
  readGoogleProfile,
  type GoogleProfileChange,
} from "./google-profile-requests";
import "./google-profile.css";

/**
 * Menu Designer › Google Maps (Plan 105, phases 0 and 1). The values that the shop
 * sets on its Google Business Profile by hand, the state of the connection,
 * and each difference between the profile and Pantry. Pantry changes nothing
 * on the profile here.
 */

const BUSINESS_PROFILE_ADDRESS = "https://business.google.com/";

const MESSAGES = defineMessages({
  en: {
    state: {
      not_configured: "Waiting for Google",
      not_connected: "Not connected",
      waiting_for_google: "Waiting for Google",
      reconnect: "Sign in again",
      choose_location: "Choose a location",
      connected: "Connected",
    },
    detail: {
      not_configured:
        "Google has not approved Kiji's access to Business Profiles yet. Until then, set the values below on the profile by hand.",
      not_connected:
        "Sign in with the Google account that manages the shop's profile. Pantry then reads the profile and shows each difference. It changes nothing on Google.",
      waiting_for_google:
        "You are signed in. Google has not approved Kiji's access to Business Profiles yet, so Pantry cannot read the profile. Set the values below by hand.",
      reconnect:
        "Google no longer accepts the saved sign-in. Sign in again to read the profile.",
      choose_location:
        "This Google account manages more than one location. Choose the shop.",
      connected: "Pantry reads the profile when you open this page.",
    },
    adminOnly: "An admin or the owner signs in with Google.",
    signIn: "Sign in with Google",
    signInAgain: "Sign in again",
    noLocations:
      "This Google account manages no location. Sign in with the account that manages the shop's profile.",
    location: "Location",
    useLocation: "Use this location",
    disconnect: "Disconnect Google…",
    disconnectQuestion: "Disconnect Google?",
    disconnectConsequence:
      "Pantry removes its access and the saved profile. The profile on Google does not change.",
    disconnectConfirm: "Disconnect",
    account: (name: string) => `Google account: ${name}`,
    readAt: (time: string) => `Read from Google: ${time}`,
    stale: "Google did not answer now. This is the saved profile.",
    differences: "Differences",
    differenceCount: (count: number) =>
      count === 1 ? "1 difference" : `${count} differences`,
    groups: {
      hours: "Opening hours",
      special: "Special days",
      profile: "Profile",
    },
    noDifferences: "The profile matches Pantry.",
    differencesNote:
      "Pantry does not change the profile yet. Change these on Google.",
    openProfile: "Open Google Business Profile",
    onMaps: "See the shop on Google Maps",
    name: "Name",
    orderLink: "Order page link",
    pantry: "Pantry",
    google: "Google",
    closed: "Closed",
    none: "None",
    values: "Values for the profile",
    stepClaim: "Claim and verify the shop on Google Business Profile.",
    stepName: "Set the name of the shop.",
    stepHours: "Set the hours.",
    stepLink: "Add the order page as the website or as the order link.",
    noHours:
      "The shop has no saved opening hours. Set them on the Hours & roster page, then copy them to the profile.",
    stepSpecialDays: "Set the special days, such as a holiday.",
    regularHours: "Regular hours",
    noLink: "The shop has no order page yet. Publish the menu first.",
    timeZone: (zone: string) => `Times are in ${zone}.`,
    copy: "Copy",
    copied: "Copied",
    specialDays: "Special days on Google",
    notLoaded: "The Google profile could not be loaded. Reload the page.",
    actionFailed: "That did not work. Try again.",
    signInFailed: "The Google sign-in did not finish. Try again.",
    days: {
      mon: "Monday",
      tue: "Tuesday",
      wed: "Wednesday",
      thu: "Thursday",
      fri: "Friday",
      sat: "Saturday",
      sun: "Sunday",
    },
  },
  ja: {
    state: {
      not_configured: "Googleの承認待ち",
      not_connected: "未接続",
      waiting_for_google: "Googleの承認待ち",
      reconnect: "再ログインが必要",
      choose_location: "店舗を選択",
      connected: "接続済み",
    },
    detail: {
      not_configured:
        "GoogleがKijiのビジネス プロフィールへのアクセスをまだ承認していません。それまでは、下の内容をプロフィールに手動で設定してください。",
      not_connected:
        "店舗のプロフィールを管理しているGoogleアカウントでログインしてください。Pantryがプロフィールを読み取り、違いを表示します。Google側の内容は変更しません。",
      waiting_for_google:
        "ログイン済みです。GoogleがKijiのビジネス プロフィールへのアクセスをまだ承認していないため、プロフィールを読み取れません。下の内容を手動で設定してください。",
      reconnect:
        "保存されたログイン情報がGoogleで無効になりました。プロフィールを読み取るには、もう一度ログインしてください。",
      choose_location:
        "このGoogleアカウントは複数の店舗を管理しています。店舗を選んでください。",
      connected:
        "このページを開いたときに、Pantryがプロフィールを読み取ります。",
    },
    adminOnly: "Googleへのログインは管理者またはオーナーが行います。",
    signIn: "Googleでログイン",
    signInAgain: "もう一度ログイン",
    noLocations:
      "このGoogleアカウントが管理している店舗はありません。店舗のプロフィールを管理しているアカウントでログインしてください。",
    location: "店舗",
    useLocation: "この店舗を使う",
    disconnect: "Googleとの接続を解除…",
    disconnectQuestion: "Googleとの接続を解除しますか？",
    disconnectConsequence:
      "Pantryのアクセス権と保存したプロフィールを削除します。Google上のプロフィールは変わりません。",
    disconnectConfirm: "解除する",
    account: (name: string) => `Googleアカウント：${name}`,
    readAt: (time: string) => `Googleから読み取った日時：${time}`,
    stale:
      "現在Googleから応答がありません。保存済みのプロフィールを表示しています。",
    differences: "違い",
    differenceCount: (count: number) => `${count}件の違い`,
    groups: {
      hours: "営業時間",
      special: "特別営業日",
      profile: "プロフィール",
    },
    noDifferences: "プロフィールはPantryと一致しています。",
    differencesNote:
      "Pantryはまだプロフィールを変更しません。Googleで変更してください。",
    openProfile: "Google ビジネス プロフィールを開く",
    onMaps: "Google マップで店舗を見る",
    name: "店名",
    orderLink: "注文ページのリンク",
    pantry: "Pantry",
    google: "Google",
    closed: "定休日",
    none: "なし",
    values: "プロフィールに設定する内容",
    stepClaim: "Google ビジネス プロフィールで店舗のオーナー確認を行います。",
    stepName: "店名を設定します。",
    stepHours: "営業時間を設定します。",
    stepLink: "注文ページをウェブサイトまたは注文リンクとして追加します。",
    noHours:
      "営業時間が保存されていません。「営業時間とシフト」で設定してから、プロフィールにコピーしてください。",
    stepSpecialDays: "祝日などの特別営業日を設定します。",
    regularHours: "曜日どおりの営業時間",
    noLink: "注文ページがまだありません。先にメニューを公開してください。",
    timeZone: (zone: string) => `時刻は${zone}です。`,
    copy: "コピー",
    copied: "コピーしました",
    specialDays: "Googleの特別営業日",
    notLoaded:
      "Googleプロフィールを読み込めませんでした。ページを再読み込みしてください。",
    actionFailed: "うまくいきませんでした。もう一度お試しください。",
    signInFailed:
      "Googleへのログインが完了しませんでした。もう一度お試しください。",
    days: {
      mon: "月曜日",
      tue: "火曜日",
      wed: "水曜日",
      thu: "木曜日",
      fri: "金曜日",
      sat: "土曜日",
      sun: "日曜日",
    },
  },
});

type Messages = (typeof MESSAGES)["en"];

/** The colour of the state line: a Portal state colour, not a new one. */
const STATE_TONE: Readonly<Record<GoogleProfileState, "ok" | "busy" | "warn">> =
  {
    not_configured: "busy",
    not_connected: "busy",
    waiting_for_google: "busy",
    reconnect: "warn",
    choose_location: "warn",
    connected: "ok",
  };

function dayText(hours: GoogleProfileDayHours, messages: Messages): string {
  return hours.length === 0
    ? messages.closed
    : hours.map((period) => `${period.opens}–${period.closes}`).join(", ");
}

/** The hours of one special day; null is a date with its weekday's hours. */
function specialDayText(
  day: GoogleProfileSpecialDay | null,
  messages: Messages,
): string {
  if (day === null) return messages.regularHours;
  return day.closed || day.opens === null || day.closes === null
    ? messages.closed
    : `${day.opens}–${day.closes}`;
}

/** The sheet has one connection, so its changes share one key. */
const CONNECTION = "connection";

export function GoogleProfilePanel(
  props: Readonly<{
    organisationId: string;
    /** The address of this sheet, where a sign-in comes back to. */
    returnPath: string;
    /** A sign-in came back with a failure. */
    signInFailed: boolean;
  }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const { organisationId } = props;
  const readPage = React.useCallback(
    (signal: AbortSignal) => readGoogleProfile(organisationId, signal),
    [organisationId],
  );
  const { read, reload } = useLatestRead(readPage);
  const [location, setLocation] = React.useState<string | null>(null);
  // One change of the connection at a time; the sheet reads again after it.
  const change = useMutation(
    (input: GoogleProfileChange, idempotencyKey: string) =>
      changeGoogleProfile(organisationId, input, idempotencyKey),
    reload,
  );
  const act = async (input: GoogleProfileChange): Promise<void> => {
    const outcome = await change.run(CONNECTION, input);
    // A sign-in continues on the consent page of Google.
    if (outcome.kind === "done" && outcome.value !== null)
      window.location.assign(outcome.value);
  };
  const busy = change.busy;
  const failed = change.state(CONNECTION).kind === "failed";

  if (read.kind === "loading") return null;
  if (read.kind === "failed")
    return (
      <p className="description-draft-error" role="alert">
        {messages.notLoaded}
      </p>
    );
  const page = read.value;
  const chosen = location ?? page.locations[0]?.location ?? null;
  return (
    <section className="google-profile">
      <div className="google-profile-status">
        <p className="google-profile-state" data-tone={STATE_TONE[page.state]}>
          <span aria-hidden="true" />
          {messages.state[page.state]}
        </p>
        <p>{messages.detail[page.state]}</p>
        {page.account === null ? null : (
          <p className="google-profile-meta">
            <span>{messages.account(page.account)}</span>
            {page.readAt === null || page.state !== "connected" ? null : (
              <span>{messages.readAt(formatBoardTime(page.readAt))}</span>
            )}
          </p>
        )}
        {page.stale ? <p role="status">{messages.stale}</p> : null}
        {props.signInFailed ? (
          <p className="description-draft-error" role="alert">
            {messages.signInFailed}
          </p>
        ) : null}
        {failed ? (
          <p className="description-draft-error" role="alert">
            {messages.actionFailed}
          </p>
        ) : null}
        <ConnectionActions
          page={page}
          busy={busy}
          messages={messages}
          chosen={chosen}
          onLocation={setLocation}
          onSignIn={() =>
            void act({ kind: "sign_in", returnPath: props.returnPath })
          }
          onUseLocation={() => {
            if (chosen !== null)
              void act({ kind: "location", location: chosen });
          }}
          onDisconnect={() => act({ kind: "disconnect" })}
        />
      </div>
      {page.profile === null ? null : (
        <Differences page={page} messages={messages} />
      )}
      <ProfileValues page={page} messages={messages} />
    </section>
  );
}

function ConnectionActions(
  props: Readonly<{
    page: GoogleProfilePage;
    busy: boolean;
    messages: Messages;
    chosen: string | null;
    onLocation: (location: string) => void;
    onSignIn: () => void;
    onUseLocation: () => void;
    onDisconnect: () => Promise<void>;
  }>,
): React.ReactNode {
  const { page, messages } = props;
  if (page.state === "not_configured") return null;
  if (!page.canManage)
    return page.state === "connected" ? null : <p>{messages.adminOnly}</p>;
  const disconnect = (
    <ConfirmInPlace
      label={messages.disconnect}
      question={messages.disconnectQuestion}
      consequence={messages.disconnectConsequence}
      confirmLabel={messages.disconnectConfirm}
      labelVariant="secondary"
      busy={props.busy}
      onConfirm={props.onDisconnect}
    />
  );
  if (page.state === "not_connected" || page.state === "reconnect")
    return (
      <div className="google-profile-actions">
        <Button
          variant="primary"
          disabled={props.busy}
          onClick={props.onSignIn}
        >
          {page.state === "reconnect" ? messages.signInAgain : messages.signIn}
        </Button>
        {page.state === "reconnect" ? disconnect : null}
      </div>
    );
  if (page.state !== "choose_location")
    return <div className="google-profile-actions">{disconnect}</div>;
  const items = page.locations.map((entry) => ({
    value: entry.location,
    label:
      entry.address === null
        ? entry.title
        : `${entry.title} · ${entry.address}`,
  }));
  return (
    <div className="google-profile-actions">
      {items.length === 0 ? (
        <p>{messages.noLocations}</p>
      ) : (
        <>
          <Select.Root
            items={items}
            value={props.chosen}
            onValueChange={(value) => {
              if (value !== null) props.onLocation(value);
            }}
          >
            <Select.Trigger aria-label={messages.location}>
              <Select.Value />
            </Select.Trigger>
            <Select.Popup>
              {items.map((location) => (
                <Select.Item key={location.value} value={location.value}>
                  {location.label}
                </Select.Item>
              ))}
            </Select.Popup>
          </Select.Root>
          <Button
            variant="primary"
            disabled={props.busy || props.chosen === null}
            onClick={props.onUseLocation}
          >
            {messages.useLocation}
          </Button>
        </>
      )}
      {disconnect}
    </div>
  );
}

/** The groups of the differences, in the order of the table. */
const DIFFERENCE_GROUPS = ["profile", "hours", "special"] as const;
type DifferenceGroup = (typeof DIFFERENCE_GROUPS)[number];

type DifferenceRow = Readonly<{
  key: string;
  group: DifferenceGroup;
  label: string;
  pantry: string;
  google: string;
}>;

function differenceRow(
  difference: GoogleProfileDifference,
  messages: Messages,
): DifferenceRow {
  switch (difference.field) {
    case "name":
      return {
        key: "name",
        group: "profile",
        label: messages.name,
        pantry: difference.pantry,
        google: difference.google,
      };
    case "hours":
      return {
        key: `hours-${difference.day}`,
        group: "hours",
        label: messages.days[difference.day],
        pantry: dayText(difference.pantry, messages),
        google: dayText(difference.google, messages),
      };
    case "special_day":
      return {
        key: `special-${difference.date}`,
        group: "special",
        label: dateLabel(difference.date),
        pantry: specialDayText(difference.pantry, messages),
        google: specialDayText(difference.google, messages),
      };
    default:
      return {
        key: "order-link",
        group: "profile",
        label: messages.orderLink,
        pantry: difference.pantry,
        google:
          difference.google.length === 0
            ? messages.none
            : difference.google.join(", "),
      };
  }
}

/**
 * A date of the profile (`2026-12-24`) as a person reads it: the weekday,
 * the month and the day, and the year when it is not this year.
 */
function dateLabel(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined)
    return date;
  const value = new Date(year, month - 1, day);
  if (Number.isNaN(value.getTime())) return date;
  return value.toLocaleDateString(portalLocale(), {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(year === new Date().getFullYear() ? {} : { year: "numeric" }),
  });
}

function Differences(
  props: Readonly<{ page: GoogleProfilePage; messages: Messages }>,
): React.ReactNode {
  const { page, messages } = props;
  const rows = page.differences.map((difference) =>
    differenceRow(difference, messages),
  );
  const specialDays = page.profile?.specialDays ?? [];
  const groups = DIFFERENCE_GROUPS.map((group) => ({
    group,
    rows: rows.filter((row) => row.group === group),
  })).filter((entry) => entry.rows.length > 0);
  return (
    <div className="google-profile-block">
      <div className="google-profile-heading">
        <h3>{messages.differences}</h3>
        {rows.length === 0 ? null : (
          <span className="google-profile-count">
            {messages.differenceCount(rows.length)}
          </span>
        )}
        <a
          className="pantry-button"
          data-variant="secondary"
          data-size="md"
          href={BUSINESS_PROFILE_ADDRESS}
          target="_blank"
          rel="noreferrer"
        >
          {messages.openProfile}
        </a>
      </div>
      {rows.length === 0 ? (
        <p>{messages.noDifferences}</p>
      ) : (
        <>
          <p>{messages.differencesNote}</p>
          <table className="google-profile-table">
            <thead>
              <tr>
                <td />
                <th scope="col">{messages.pantry}</th>
                <th scope="col">{messages.google}</th>
              </tr>
            </thead>
            {groups.map((entry) => (
              <tbody key={entry.group}>
                <tr className="google-profile-group">
                  <th scope="rowgroup" colSpan={3}>
                    {messages.groups[entry.group]}
                  </th>
                </tr>
                {entry.rows.map((row) => (
                  <tr key={row.key}>
                    <th scope="row">{row.label}</th>
                    <td>{row.pantry}</td>
                    <td>{row.google}</td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </>
      )}
      {specialDays.length === 0 ? null : (
        <p>
          {messages.specialDays}:{" "}
          {specialDays
            .map(
              (day) =>
                `${dateLabel(day.date)} ${specialDayText(day, messages)}`,
            )
            .join(", ")}
        </p>
      )}
      {page.profile?.mapsUri == null ? null : (
        <p className="google-profile-links">
          <a href={page.profile.mapsUri} target="_blank" rel="noreferrer">
            {messages.onMaps}
          </a>
        </p>
      )}
    </div>
  );
}

function weekLines(
  week: GoogleProfileWeekHours,
  messages: Messages,
): readonly string[] {
  return MENU_HOUR_DAYS.map(
    (day) => `${messages.days[day]}: ${dayText(week[day], messages)}`,
  );
}

/** Phase 0: what the shop sets on its profile by hand, with Pantry's values. */
function ProfileValues(
  props: Readonly<{ page: GoogleProfilePage; messages: Messages }>,
): React.ReactNode {
  const { page, messages } = props;
  const { pantry } = page;
  return (
    <div className="google-profile-block">
      <h3>{messages.values}</h3>
      <ol className="google-profile-steps">
        <li>
          <span>{messages.stepClaim}</span>
          <a href={BUSINESS_PROFILE_ADDRESS} target="_blank" rel="noreferrer">
            {messages.openProfile}
          </a>
        </li>
        <li>
          <span>{messages.stepName}</span>
          <CopyValue value={pantry.name} messages={messages} />
        </li>
        <li>
          <span>{messages.stepHours}</span>
          {pantry.hours === null ? (
            <span>{messages.noHours}</span>
          ) : (
            <>
              <CopyValue
                value={weekLines(pantry.hours, messages).join("\n")}
                messages={messages}
              />
              {pantry.timeZone === null ? null : (
                <span>{messages.timeZone(pantry.timeZone)}</span>
              )}
            </>
          )}
        </li>
        {pantry.specialDays.length === 0 ? null : (
          <li>
            <span>{messages.stepSpecialDays}</span>
            <CopyValue
              value={pantry.specialDays
                .map((day) => `${day.date}: ${specialDayText(day, messages)}`)
                .join("\n")}
              messages={messages}
            />
          </li>
        )}
        <li>
          <span>{messages.stepLink}</span>
          {pantry.orderPageUrl === null ? (
            <span>{messages.noLink}</span>
          ) : (
            <CopyValue value={pantry.orderPageUrl} messages={messages} />
          )}
        </li>
      </ol>
    </div>
  );
}

function CopyValue(
  props: Readonly<{ value: string; messages: Messages }>,
): React.ReactNode {
  const [copied, setCopied] = React.useState(false);
  // A browser that refuses the clipboard leaves the value to select by hand.
  const copy = (): Promise<void> =>
    navigator.clipboard.writeText(props.value).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  return (
    <div className="google-profile-value">
      <code>{props.value}</code>
      <Button variant="secondary" onClick={() => void copy()}>
        {copied ? props.messages.copied : props.messages.copy}
      </Button>
    </div>
  );
}
