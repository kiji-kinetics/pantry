(function () {
  var action = new URLSearchParams(window.location.search).get("action") || "";
  var message = { kind: "pantry:approval-signed-in", action: action };
  try {
    var channel = new BroadcastChannel("pantry-approval-sign-in");
    channel.postMessage(message);
    channel.close();
  } catch (error) {}
  try {
    if (window.opener) window.opener.postMessage(message, window.location.origin);
  } catch (error) {}
  window.setTimeout(function () { window.close(); }, 150);
})();
