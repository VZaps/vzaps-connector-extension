const requestType = "vzaps-passkey-get";
const pingType = "vzaps-passkey-ping";
const responseType = "vzaps-passkey-result";

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForTabComplete(tabId) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error("Timed out waiting for WhatsApp Web"));
    }, 60000);

    function listener(updatedTabId, info) {
      if (updatedTabId !== tabId || info.status !== "complete") {
        return;
      }
      clearTimeout(timeout);
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    }

    chrome.tabs.onUpdated.addListener(listener);
  });
}

async function getWhatsAppTab() {
  const tabs = await chrome.tabs.query({ url: "https://web.whatsapp.com/*" });
  if (tabs.length > 0 && tabs[0].id) {
    await chrome.tabs.update(tabs[0].id, { active: true });
    if (tabs[0].windowId) {
      await chrome.windows.update(tabs[0].windowId, { focused: true });
    }
    return tabs[0].id;
  }

  const tab = await chrome.tabs.create({ url: "https://web.whatsapp.com/", active: true });
  if (!tab.id) {
    throw new Error("Could not open WhatsApp Web");
  }
  await waitForTabComplete(tab.id);
  return tab.id;
}

async function resolveSenderTabId(sender) {
  if (sender?.tab?.id) {
    return sender.tab.id;
  }
  if (!sender?.url) {
    return undefined;
  }
  const tabs = await chrome.tabs.query({ url: sender.url });
  return tabs[0]?.id;
}

async function pingWhatsAppBridge(tabId) {
  try {
    const response = await chrome.tabs.sendMessage(tabId, { type: pingType });
    return !!response?.ready;
  } catch {
    return false;
  }
}

async function waitForWhatsAppBridge(tabId, attempts, startDelayMs = 250) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (await pingWhatsAppBridge(tabId)) {
      return;
    }
    await delay(startDelayMs + attempt * 150);
  }
  throw new Error("WhatsApp passkey bridge is not ready");
}

async function ensureWhatsAppPasskeyBridge(tabId) {
  try {
    await waitForWhatsAppBridge(tabId, 8);
    return;
  } catch {
    // Existing WhatsApp tabs often miss content scripts until reload.
  }

  await chrome.tabs.reload(tabId);
  await waitForTabComplete(tabId);
  await waitForWhatsAppBridge(tabId, 12, 300);
}

async function sendPasskeyRequest(tabId, publicKey) {
  const requestId = crypto.randomUUID();
  try {
    return await chrome.tabs.sendMessage(tabId, {
      type: requestType,
      requestId,
      publicKey,
    });
  } catch (error) {
    const runtimeMessage = chrome.runtime.lastError?.message;
    throw new Error(runtimeMessage || (error && error.message ? error.message : String(error)));
  }
}

async function runWebAuthn(publicKey) {
  const tabId = await getWhatsAppTab();

  if (!(await pingWhatsAppBridge(tabId))) {
    await ensureWhatsAppPasskeyBridge(tabId);
  }

  const response = await sendPasskeyRequest(tabId, publicKey);

  if (!response) {
    throw new Error("Could not reach WhatsApp Web passkey bridge");
  }
  if (response.error) {
    throw new Error(String(response.error));
  }
  if (!response.credential) {
    throw new Error("Passkey confirmation was not completed");
  }
  return { credential: response.credential, tabId };
}

async function focusTab(tab) {
  if (!tab || !tab.id) {
    return;
  }
  await chrome.tabs.update(tab.id, { active: true });
  if (tab.windowId) {
    await chrome.windows.update(tab.windowId, { focused: true });
  }
}

async function handlePasskeyRequest(publicKey, sender) {
  const { credential, tabId: whatsAppTabId } = await runWebAuthn(publicKey);
  if (sender?.tab) {
    await focusTab(sender.tab);
    await closeTab(whatsAppTabId);
    return credential;
  }
  const tabId = await resolveSenderTabId(sender);
  if (tabId) {
    const tab = await chrome.tabs.get(tabId);
    await focusTab(tab);
  }
  await closeTab(whatsAppTabId);
  return credential;
}

async function closeTab(tabId) {
  if (!tabId) {
    return;
  }
  try {
    await chrome.tabs.remove(tabId);
  } catch {
    // The tab may have been closed manually while the passkey prompt was open.
  }
}

async function handlePasskeyRequestError(error, sender) {
  if (sender?.tab) {
    await focusTab(sender.tab);
    return;
  }
  const tabId = await resolveSenderTabId(sender);
  if (tabId) {
    const tab = await chrome.tabs.get(tabId);
    await focusTab(tab);
  }
  return error;
}

function handleExternalMessage(message, sender, sendResponse) {
  if (!message?.requestId) {
    return false;
  }

  if (message.type === pingType) {
    sendResponse({ type: responseType, requestId: message.requestId, available: true });
    return false;
  }

  if (message.type !== requestType) {
    return false;
  }

  void handlePasskeyRequest(message.publicKey, sender)
    .then((credential) => {
      sendResponse({ credential, requestId: message.requestId });
    })
    .catch(async (error) => {
      await handlePasskeyRequestError(error, sender);
      sendResponse({
        requestId: message.requestId,
        error: error && error.message ? error.message : String(error),
      });
    });
  return true;
}

chrome.runtime.onMessageExternal.addListener(handleExternalMessage);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== requestType) {
    return false;
  }

  void handlePasskeyRequest(message.publicKey, sender)
    .then((credential) => {
      sendResponse({ credential, requestId: message.requestId });
    })
    .catch(async (error) => {
      await handlePasskeyRequestError(error, sender);
      sendResponse({
        requestId: message.requestId,
        error: error && error.message ? error.message : String(error),
      });
    });
  return true;
});
