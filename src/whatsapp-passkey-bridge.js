const pingType = "vzaps-passkey-ping";
const requestType = "vzaps-passkey-get";

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message) {
    return false;
  }

  if (message.type === pingType) {
    sendResponse({ ready: true });
    return false;
  }

  if (message.type !== requestType) {
    return false;
  }

  const requestId = message.requestId || `${Date.now()}-${Math.random()}`;

  function onResult(event) {
    if (!event.detail || event.detail.requestId !== requestId) {
      return;
    }
    window.removeEventListener("vzaps-passkey-result", onResult);
    sendResponse(event.detail);
  }

  window.addEventListener("vzaps-passkey-result", onResult);
  window.dispatchEvent(
    new CustomEvent("vzaps-passkey-run", {
      detail: { ...message, requestId },
    }),
  );
  return true;
});
