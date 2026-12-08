import React from "react";
import { toast } from "sonner";
import type { PreferenceArea, UserId } from "@kiji-kinetics/control-api";
import {
  DEFAULT_LANGUAGE,
  defineMessages,
  type Language,
} from "@kiji-kinetics/std/language";
import { LanguageScope } from "../language";
import { UserPreferenceOwner } from "./owner";

const MESSAGES = defineMessages({
  en: {
    notSynced: "Your preferences have not synced.",
    keptHere: "Your choices remain available in this session.",
    retry: "Retry",
  },
  ja: {
    notSynced: "設定を保存できませんでした。",
    keptHere: "このタブでは選んだ設定のまま使えます。",
    retry: "再試行",
  },
});

export const UserPreferencesContext =
  React.createContext<UserPreferenceOwner | null>(null);
const AREAS: readonly PreferenceArea[] = [
  "appearance",
  "chat",
  "kitchen",
  "language",
  "recipes",
];

export function UserPreferencesProvider(
  props: Readonly<{ userId: UserId; children: React.ReactNode }>,
): React.ReactNode {
  const [owner] = React.useState(createOwner.bind(null, props.userId));
  const feedback = React.useRef(new Map<PreferenceArea, string | number>());
  React.useEffect(startOwner.bind(null, owner, feedback.current), [owner]);
  React.useSyncExternalStore(
    owner.subscribe.bind(owner),
    owner.getVersion.bind(owner),
  );
  const language = chosenLanguage(owner);
  React.useEffect(
    reportFailures.bind(null, owner, feedback.current, language),
    [owner, owner.getVersion(), language],
  );
  return (
    <UserPreferencesContext.Provider value={owner}>
      <LanguageScope language={language}>{props.children}</LanguageScope>
    </UserPreferencesContext.Provider>
  );
}
function createOwner(userId: UserId): UserPreferenceOwner {
  return new UserPreferenceOwner(userId);
}
/** The language that the person chose; English until the choice loads. */
function chosenLanguage(owner: UserPreferenceOwner): Language {
  const document = owner.document("language");
  return document.area === "language"
    ? document.values.language
    : DEFAULT_LANGUAGE;
}
function startOwner(
  owner: UserPreferenceOwner,
  feedback: Map<PreferenceArea, string | number>,
): () => void {
  owner.start();
  return disposeOwner.bind(null, owner, feedback);
}
function disposeOwner(
  owner: UserPreferenceOwner,
  feedback: Map<PreferenceArea, string | number>,
): void {
  owner.dispose();
  for (const id of feedback.values()) toast.dismiss(id);
  feedback.clear();
}
function reportFailures(
  owner: UserPreferenceOwner,
  feedback: Map<PreferenceArea, string | number>,
  language: Language,
): void {
  const messages = MESSAGES[language];
  for (const area of AREAS) {
    const existing = feedback.get(area);
    if (!owner.failed(area)) {
      if (existing !== undefined) {
        feedback.delete(area);
        toast.dismiss(existing);
      }
    } else if (existing === undefined) {
      const id = toast.error(messages.notSynced, {
        description: messages.keptHere,
        duration: Infinity,
        position: "bottom-center",
        closeButton: true,
        action: {
          label: messages.retry,
          onClick: owner.retry.bind(owner, area),
        },
      });
      feedback.set(area, id);
    }
  }
}
const subscribeEmpty = (_listener: () => void): (() => void) =>
  unsubscribeEmpty;
function unsubscribeEmpty(): void {}
function emptyVersion(): number {
  return 0;
}
export function useUserPreferences(
  area: PreferenceArea,
): UserPreferenceOwner | null {
  const owner = React.useContext(UserPreferencesContext);
  React.useSyncExternalStore(
    owner === null ? subscribeEmpty : owner.subscribe.bind(owner),
    owner === null ? emptyVersion : owner.getVersion.bind(owner),
  );
  React.useEffect(loadArea.bind(null, owner, area), [owner, area]);
  return owner;
}
function loadArea(
  owner: UserPreferenceOwner | null,
  area: PreferenceArea,
): void {
  void owner?.load(area);
}
