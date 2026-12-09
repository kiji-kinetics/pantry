/**
 * Shown in place when an action is refused for a permission that the person
 * lacks. An owner or admin allows it here, through the same Access mutations
 * as the Access page: Allow switches the capability on when it is off and
 * adds the grant that the refusal named. The action then runs again. A
 * member who cannot change Access sees who must allow it.
 */
import React from "react";
import { UserRound } from "lucide-react";
import {
  parsePermissionRequiredProblem,
  type PermissionRequired,
} from "@kiji-kinetics/control-api";
import {
  ControlApiError,
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import {
  PermissionRequestDialog,
  PantryMark,
  type PermissionRequestDecision,
} from "@kiji-kinetics/ui/index";
import { createAccessRouteTransport } from "./api";
import type { AccessRouteTransport } from "@kiji-kinetics/control-api/portal/access-models";
import { CAPABILITY_TEXTS } from "@kiji-kinetics/control-api/texts/capabilities";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import {
  createGrants,
  enableCapabilities,
  mayEnableEvery,
} from "./permission-enable";

const MESSAGES = defineMessages({
  en: {
    you: "You",
    close: "Close",
    cancel: "Cancel",
    askOwner: (label: string) =>
      `Ask an owner or admin of this workspace to allow you to ${label}. Only they can allow it.`,
    title: (action: string, label: string) =>
      `${action} needs permission to ${label}`,
    listHeading: "This will allow you to:",
    allowWorkspace:
      "Allow turns this on for the whole workspace, then tries again.",
    allowGrant: (grantScope: string) =>
      `Allow gives you this permission ${grantScope}, then tries again.`,
    turnOffWorkspace:
      "Every role that holds this permission can then use it. Turn it off in Access and data flow.",
    turnOffBoth:
      "Allow also turns this on for the whole workspace. Change both in Access and data flow.",
  },
  ja: {
    you: "あなた",
    close: "閉じる",
    cancel: "キャンセル",
    askOwner: (label) =>
      `このワークスペースのオーナーまたは管理者に、「${label}」の許可を依頼してください。許可できるのはオーナーと管理者だけです。`,
    title: (action, label) => `「${action}」には「${label}」の権限が必要です`,
    listHeading: "許可される内容:",
    allowWorkspace:
      "「許可」を押すと、ワークスペース全体でこれをオンにして、もう一度実行します。",
    allowGrant: (grantScope) =>
      `「許可」を押すと、${grantScope}この権限を付与して、もう一度実行します。`,
    turnOffWorkspace:
      "この権限を持つすべての役割が使えるようになります。オフにするには「アクセスとデータの流れ」を開いてください。",
    turnOffBoth:
      "「許可」を押すと、ワークスペース全体でもこれがオンになります。どちらも「アクセスとデータの流れ」で変更できます。",
  },
});

type Messages = (typeof MESSAGES)["en"];

type Props = Readonly<{
  organisationId: string;
  permission: PermissionRequired;
  /** The refused action, as on its button: "Send for approval". */
  action: string;
  /**
   * What a grant covers, as "for this product only". In Japanese it leads
   * the verb: "この商品だけを対象に".
   */
  grantScope: string;
  onAllowed: () => void;
  onClose: () => void;
  access?: Pick<AccessRouteTransport, "read" | "mutate">;
  /**
   * The language of the text, with `action` and `grantScope` in it: the
   * caller passes `useLanguage()`. A contract reads no Portal state.
   */
  language: Language;
}>;

type Authority = "loading" | "grant" | "explain";

/** The permission that a refused control request names, if any. */
export function permissionRequiredOf(
  caught: unknown,
): PermissionRequired | null {
  return caught instanceof ControlApiError
    ? parsePermissionRequiredProblem(caught.details)
    : null;
}

const ACCESS = createAccessRouteTransport(
  controlRead,
  controlMutation,
  noGoogleDrivePicker,
);

export function PermissionRequiredPrompt(props: Props): React.ReactNode {
  const { organisationId, permission, onAllowed } = props;
  const language = props.language;
  const messages = MESSAGES[language];
  const access = props.access ?? ACCESS;
  const [authority, setAuthority] = React.useState<Authority>("loading");
  const [pending, setPending] = React.useState<"allow" | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  // The caller removes the prompt when it closes: it fades out first.
  const [open, setOpen] = React.useState(true);
  const leave = setOpen.bind(null, false);

  React.useEffect(() => {
    let current = true;
    void access.read(organisationId, null, null).then((result) => {
      if (current)
        setAuthority(
          result.ok && mayEnableEvery(result.value, [permission])
            ? "grant"
            : "explain",
        );
    });
    return () => {
      current = false;
    };
  }, [access, organisationId, permission]);

  const allow = React.useCallback(async (): Promise<boolean> => {
    setPending("allow");
    setError(null);
    try {
      const failure =
        (await enableCapabilities(
          access,
          organisationId,
          [permission],
          language,
        )) ??
        (permission.grant === null
          ? null
          : await createGrants(
              access,
              organisationId,
              [permission.grant],
              language,
            ));
      if (failure !== null) {
        setError(failure);
        return false;
      }
      onAllowed();
      return true;
    } finally {
      setPending(null);
    }
  }, [access, organisationId, permission, onAllowed, language]);

  // English reads the label inside its sentence; Japanese quotes it.
  const itemLabel = CAPABILITY_TEXTS.in(language, permission.label);
  const label = language === "en" ? lowerFirst(itemLabel) : itemLabel;
  const decision: PermissionRequestDecision =
    authority === "explain"
      ? {
          kind: "explain",
          message: messages.askOwner(label),
          pending: null,
          error: null,
          primary: { label: messages.close, onSelect: leave },
          secondary: null,
        }
      : {
          kind: "grant",
          pending: authority === "loading" ? "allow" : pending,
          error,
          onAllow: allow,
          onDeny: leave,
          denyLabel: messages.cancel,
        };
  return (
    <PermissionRequestDialog
      open={open}
      onClose={leave}
      onClosed={props.onClose}
      requester={{ name: messages.you, icon: <UserRound aria-hidden="true" /> }}
      target={{ name: "Kiji Pantry", icon: <PantryMark /> }}
      title={messages.title(props.action, label)}
      subtitle={subtitle(messages, permission, props.grantScope)}
      listHeading={messages.listHeading}
      items={[
        {
          id: permission.capabilityId,
          label: itemLabel,
          description: CAPABILITY_TEXTS.in(language, permission.description),
          required: true,
        },
      ]}
      selectedIds={[permission.capabilityId]}
      onSelectionChange={ignoreSelection}
      decision={decision}
      footnote={footnote(messages, permission)}
      signedInAs={null}
    />
  );
}

function subtitle(
  messages: Messages,
  permission: PermissionRequired,
  grantScope: string,
): string {
  return permission.grant === null
    ? messages.allowWorkspace
    : messages.allowGrant(grantScope);
}

function footnote(
  messages: Messages,
  permission: PermissionRequired,
): string | null {
  if (permission.mode === "enabled") return null;
  return permission.grant === null
    ? messages.turnOffWorkspace
    : messages.turnOffBoth;
}

function noGoogleDrivePicker(): Promise<null> {
  return Promise.resolve(null);
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function ignoreSelection(): void {
  // The single item is required, so the selection cannot change.
}
