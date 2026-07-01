(function () {
  if (globalThis.__vzapsPasskeyBridgeLoaded) {
    return;
  }
  globalThis.__vzapsPasskeyBridgeLoaded = true;

  const requestType = "vzaps-passkey-get";
  const pingType = "vzaps-passkey-ping";
  const responseType = "vzaps-passkey-result";

  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data) {
      return;
    }

    if (event.data.type === pingType) {
      window.postMessage(
        { type: responseType, requestId: event.data.requestId, available: true },
        window.location.origin,
      );
      return;
    }

    if (event.data.type !== requestType) {
      return;
    }

    const { requestId, publicKey } = event.data;
    window.postMessage({ type: responseType, requestId, ack: true }, window.location.origin);

    chrome.runtime.sendMessage({ type: requestType, requestId, publicKey }, (response) => {
      if (chrome.runtime.lastError) {
        window.postMessage(
          { type: responseType, requestId, error: chrome.runtime.lastError.message },
          window.location.origin,
        );
        return;
      }

      window.postMessage(
        {
          type: responseType,
          requestId,
          credential: response && response.credential,
          error: response && response.error,
        },
        window.location.origin,
      );
    });
  });
})();
