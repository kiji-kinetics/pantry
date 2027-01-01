type PopupSignIn = "signed_in" | "closed" | "blocked";

const CHANNEL = "pantry-approval-sign-in";
const RETURN_PAGE = "/approval-signed-in.html";
const MAX_WAIT_MS = 10 * 60 * 1000;
const PASSKEY_SUBJECT = "passkey";

export function signInForApproval(
  organisationId: string,
  subjectId: string,
): Promise<PopupSignIn> {
  return openGoogleSignIn(subjectId, {
    purpose: "approval",
    organisation: organisationId,
    action: subjectId,
  });
}

export function signInForPasskey(): Promise<PopupSignIn> {
  return openGoogleSignIn(PASSKEY_SUBJECT, { purpose: "passkey" });
}

function openGoogleSignIn(
  subject: string,
  purpose: Readonly<Record<string, string>>,
): Promise<PopupSignIn> {
  const query = new URLSearchParams({
    ...purpose,
    returnTo: `${RETURN_PAGE}?${new URLSearchParams({ action: subject })}`,
  });
  const width = 520;
  const height = 680;
  const left = Math.max(
    0,
    Math.round(window.screenX + (window.outerWidth - width) / 2),
  );
  const top = Math.max(
    0,
    Math.round(window.screenY + (window.outerHeight - height) / 3),
  );
  const popup = window.open(
    `/v1/control/auth/google/start?${query.toString()}`,
    "pantry-approval-sign-in",
    `popup,width=${width},height=${height},left=${left},top=${top}`,
  );
  if (popup === null) return Promise.resolve("blocked");
  return new Promise((resolve) => {
    let done = false;
    const channel =
      typeof BroadcastChannel === "function"
        ? new BroadcastChannel(CHANNEL)
        : null;
    const finish = (result: PopupSignIn): void => {
      if (done) return;
      done = true;
      channel?.close();
      window.removeEventListener("message", onMessage);
      window.clearInterval(poll);
      window.clearTimeout(limit);
      resolve(result);
    };
    const signedIn = (data: unknown): boolean =>
      typeof data === "object" &&
      data !== null &&
      (data as { kind?: unknown }).kind === "pantry:approval-signed-in" &&
      (data as { action?: unknown }).action === subject;
    const onMessage = (event: MessageEvent): void => {
      if (event.origin === window.location.origin && signedIn(event.data))
        finish("signed_in");
    };
    if (channel !== null)
      channel.onmessage = (event: MessageEvent) => {
        if (signedIn(event.data)) finish("signed_in");
      };
    window.addEventListener("message", onMessage);
    const poll = window.setInterval(() => {
      if (popup.closed) finish("closed");
    }, 500);
    const limit = window.setTimeout(() => finish("closed"), MAX_WAIT_MS);
  });
}
