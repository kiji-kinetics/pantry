import type { ProviderCompletionTerminal } from "./provider-callback";
import { cardPage } from "@kiji-kinetics/control/worker/card-page/card-page";

export function providerCompletionPage(
  provider: string,
  attemptId: string,
  terminal: ProviderCompletionTerminal,
  portalOrigin: string,
  returnPath: string,
): Response {
  const message = JSON.stringify({
    type: "pantry.provider-attempt.completed",
    attempt_id: attemptId,
    terminal_state: terminal.kind,
    failure_reason_code: terminal.failureReasonCode,
    provider,
  });
  const expectedOrigin = JSON.stringify(portalOrigin);
  const expectedAttemptId = JSON.stringify(attemptId);
  const returnUrl = JSON.stringify(
    new URL(returnPath, portalOrigin).toString(),
  );
  const connected = terminal.kind === "connected";
  const failed = terminal.kind === "failed";
  return cardPage({
    language: "en",
    tab: connected
      ? "Connected"
      : failed
        ? "Connection not finished"
        : "Authorization received",
    tone: connected ? "ok" : failed ? "warn" : "neutral",
    title: connected
      ? "You&rsquo;re connected"
      : failed
        ? "Connection not finished"
        : "Authorization received",
    detail: `<p class="card-copy" id="status" role="status">${
      connected
        ? "Taking you back to Pantry&hellip;"
        : failed
          ? "Head back to Pantry for the next step."
          : "Head back to Pantry to see where this connection landed."
    }</p>`,
    action: `<a class="card-action" id="return-link" href=${returnUrl}>Back to Pantry</a>`,
    footnote: "If nothing happens, use the button above.",
    script: `
    const portalOrigin = ${expectedOrigin};
    const attemptId = ${expectedAttemptId};
    const completion = ${message};
    const returnUrl = ${returnUrl};
    const status = document.getElementById("status");
    // Provider consent pages are adopting Cross-Origin-Opener-Policy (their
    // report-only headers already announce it), which severs window.opener
    // once enforced. BroadcastChannel reaches the same-origin portal tab
    // either way, so completion and acknowledgement travel both routes.
    const channel = "BroadcastChannel" in window
      ? new BroadcastChannel("pantry-provider-attempt")
      : null;
    let settled = false;
    function sendCompletion() {
      if (window.opener !== null) {
        window.opener.postMessage(completion, portalOrigin);
      }
      if (channel !== null) channel.postMessage(completion);
    }
    function isAcknowledgement(data) {
      if (typeof data !== "object" || data === null) return false;
      return data.type === "pantry.provider-attempt.ack" && data.attempt_id === attemptId;
    }
    function returnToPortal() {
      status.textContent = "Taking you back to Pantry…";
      window.location.replace(returnUrl);
    }
    function settle() {
      if (settled) return;
      settled = true;
      status.textContent = "All set. Closing this tab…";
      if (window.opener !== null) window.opener.focus();
      window.close();
      // A severed popup may refuse close(); the timer dies with the
      // document when close() succeeds.
      window.setTimeout(returnToPortal, 400);
    }
    function receiveWindowAcknowledgement(event) {
      if (event.origin !== portalOrigin || event.source !== window.opener) return;
      if (isAcknowledgement(event.data)) settle();
    }
    function receiveChannelAcknowledgement(event) {
      if (isAcknowledgement(event.data)) settle();
    }
    function returnUnlessSettled() {
      if (!settled) returnToPortal();
    }
    window.addEventListener("message", receiveWindowAcknowledgement);
    if (channel !== null) {
      channel.addEventListener("message", receiveChannelAcknowledgement);
    }
    if (window.opener === null && channel === null) {
      returnToPortal();
    } else {
      sendCompletion();
      window.setInterval(sendCompletion, 1000);
      if (window.opener === null) window.setTimeout(returnUnlessSettled, 4000);
    }
  `,
  });
}

export function providerCallbackFailurePage(
  reasonCode: string,
  status: number,
  portalOrigin: string,
  returnPath: string,
): Response {
  const detail = providerCallbackFailureDetail(reasonCode);
  const returnUrl = JSON.stringify(
    new URL(returnPath, portalOrigin).toString(),
  );
  return cardPage({
    language: "en",
    tab: "Connection not finished",
    tone: "warn",
    title: "We couldn&rsquo;t finish that connection",
    detail: `<p class="card-copy">${detail}</p>`,
    action: `<a class="card-action" href=${returnUrl}>Back to Pantry</a>`,
    footnote: "Nothing was changed in your workspace.",
    status,
  });
}

function providerCallbackFailureDetail(reasonCode: string): string {
  switch (reasonCode) {
    case "provider_oauth_denied":
      return "Access was declined at the provider. You can try again whenever you are ready.";
    case "authorization_expired":
      return "This request sat idle too long and expired. Starting a fresh connection should sort it out.";
    case "provider_state_replayed":
    case "provider_state_invalid":
    case "provider_callback_signature_invalid":
      return "We could not verify this response, so we stopped here. Start a new connection to try again.";
    case "provider_asset_missing":
      return "The sign-in finished without sharing the business account that Pantry needs, so nothing was stored. Pantry explains what to do next.";
    default:
      return "Something went wrong partway through. Pantry has the details and a way to retry.";
  }
}
