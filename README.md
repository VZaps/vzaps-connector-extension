# VZaps Connector

Customizable browser extension used to complete WhatsApp pairing flows that require passkey confirmation.

The extension is intentionally small so VZaps API integrators can publish a branded copy under their own Chrome Web Store or Edge Add-ons account. It opens or focuses `https://web.whatsapp.com`, runs `navigator.credentials.get(...)` in the WhatsApp Web origin, returns `credential.toJSON()` to the page that started the flow, and then focuses that original tab again. The user still confirms the passkey on their own device or authenticator.

## How It Works

1. Your application calls `GET /instances/{id}/session/qr`.
2. If VZaps returns `pairing_status=qr`, show `qr_code` normally.
3. If VZaps returns `pairing_status=passkey_required`, send `passkey_public_key` to the extension through `chrome.runtime.sendMessage(<extensionId>, ...)` or `window.postMessage` when the bridge content script is present on your allowed origin.
4. The extension opens or focuses WhatsApp Web and asks the browser for the passkey response.
5. After the user confirms, the extension posts `credential.toJSON()` back to your page.
6. Your application sends that JSON to `POST /instances/{id}/session/passkey/response`.
7. Continue polling `GET /instances/{id}/session/qr` until `connected`.

## Customize the Extension

### Change the Name

Edit these files:

- `manifest.json`
  - `name`: public extension name shown in Chrome.
  - `short_name`: shorter name used in compact UI.
  - `description`: Chrome Web Store package summary.
- `package.json`
  - `name`: package/zip prefix used by `npm run package`.
  - `description`: repository/package description.

Example:

```json
{
  "name": "Acme WhatsApp Connector",
  "short_name": "Acme Connector",
  "description": "Connects Acme pairing flows with WhatsApp Web using explicit user confirmation."
}
```

### Change the Icons

Replace the PNG files in `icons/` with your own branded files using the exact same names and dimensions:

- `icons/icon-16.png`
- `icons/icon-32.png`
- `icons/icon-48.png`
- `icons/icon-128.png`

Use `icons/icon-128.png` as the Chrome Web Store "Store icon" too, unless your listing has a separate marketing asset.

### Change the Store Package Name

The release zip name comes from `package.json:name` and `manifest.json:version`.

Example:

```json
{
  "name": "acme-whatsapp-connector",
  "version": "0.1.0"
}
```

Generates:

```text
releases/acme-whatsapp-connector-0.1.0.zip
```

## Build and Package

```powershell
npm run validate
npm run build
npm run package
```

For local development with `localhost` / `127.0.0.1`:

```powershell
npm run build:dev
```

For integrators that need the connector to work from any frontend URL:

```powershell
npm run build:all
npm run package:all
```

Load unpacked from `dist/` after `build:dev` or `build:all`. The official VZaps Chrome Web Store package must **not** include localhost or all-URL matches, so `npm run build` and `npm run package` produce the restricted store-safe manifest only.

Outputs:

- `dist/`: unpacked extension for local testing.
- `releases/<package-name>-<version>.zip`: upload package for extension stores.
- `releases/<package-name>-all-urls-<version>.zip`: ZIP that injects the pairing bridge on any URL.

## Local Test

1. Run `npm run build:dev`.
2. Open `chrome://extensions` or `edge://extensions`.
3. Enable developer mode.
4. Choose "Load unpacked".
5. Select `dist/`.
6. Start WhatsApp pairing and use **Check extension** if the modal still asks for the connector.

The official VZaps build only injects its bridge on `https://*.vzaps.com/*`, `https://vzaps.com/*`, and localhost. Local ZIP installs should use the bridge mode, because Chrome generates a different extension ID for each unpacked install. If your frontend runs on a different domain and you do not want to customize the manifest per domain, use `npm run package:all`.

After install, reload the application page once so the content script can attach to the current tab. If detection still fails, click **Check extension** in the modal or reload the extension card in `chrome://extensions`.

For local VZaps Web dev, keep `passkeyHelperValidationMode: 'bridge'`. After the extension is published in a browser store, switch to `passkeyHelperValidationMode: 'extension_id'` and set `passkeyHelperExtensionId` to the published extension ID if you want strict ID validation.

## Permissions Model

The official extension intentionally avoids broad permissions:

- `tabs`: open or focus WhatsApp Web and return focus to the application tab after explicit user confirmation.
- Content scripts only on:
  - `https://*.vzaps.com/*`, `https://vzaps.com/*`, and localhost for the pairing bridge
  - `https://web.whatsapp.com/*` for the passkey WebAuthn step
- `externally_connectable` on the same VZaps and localhost origins for direct `chrome.runtime.sendMessage(...)`.

It does **not** use:

- `<all_urls>`
- `host_permissions`
- `scripting`
- `activeTab`

`activeTab` is not a fit here because pairing starts from the VZaps application flow, not from a click on the extension icon.

Integrators running their own frontend on a custom domain can either fork the extension and add their origin to both `externally_connectable.matches` and the bridge `content_scripts.matches`, or use the all-URLs package generated by `npm run package:all`.

## JavaScript Protocol

The examples below use **bridge mode** (`window.postMessage`). This is the default for unpacked installs, the all-URLs ZIP, and the official extension on allowed origins. After publishing to a browser store, you can optionally use **extension ID mode** with `chrome.runtime.sendMessage(<extensionId>, ...)` instead (see [Local Test](#local-test) for `passkeyHelperValidationMode`).

The extension listens for `window.postMessage` messages from the page where pairing started.

### Ping the Extension

Use this to check if the extension is installed and injected into the current tab.

```js
function isConnectorAvailable(timeoutMs = 2000) {
  return new Promise((resolve) => {
    const requestId = crypto.randomUUID();
    const timeout = window.setTimeout(() => {
      window.removeEventListener("message", onMessage);
      resolve(false);
    }, timeoutMs);

    function onMessage(event) {
      if (
        event.source !== window ||
        event.data?.type !== "vzaps-passkey-result" ||
        event.data?.requestId !== requestId
      ) {
        return;
      }
      window.clearTimeout(timeout);
      window.removeEventListener("message", onMessage);
      resolve(Boolean(event.data.available));
    }

    window.addEventListener("message", onMessage);
    window.postMessage({ type: "vzaps-passkey-ping", requestId }, window.location.origin);
  });
}
```

### Request a Passkey Response

Pass the exact `passkey_public_key` returned by VZaps.

```js
function requestWhatsAppPasskey(publicKey, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const requestId = crypto.randomUUID();
    let acknowledged = false;

    const ackTimeout = window.setTimeout(() => {
      if (!acknowledged) {
        cleanup();
        reject(new Error("Connector extension is not available"));
      }
    }, 2000);

    const resultTimeout = window.setTimeout(() => {
      cleanup();
      reject(new Error("Passkey confirmation timed out"));
    }, timeoutMs);

    function cleanup() {
      window.clearTimeout(ackTimeout);
      window.clearTimeout(resultTimeout);
      window.removeEventListener("message", onMessage);
    }

    function onMessage(event) {
      if (
        event.source !== window ||
        event.data?.type !== "vzaps-passkey-result" ||
        event.data?.requestId !== requestId
      ) {
        return;
      }

      if (event.data.ack) {
        acknowledged = true;
        window.clearTimeout(ackTimeout);
        return;
      }

      cleanup();
      if (event.data.error) {
        reject(new Error(String(event.data.error)));
        return;
      }
      resolve(event.data.credential);
    }

    window.addEventListener("message", onMessage);
    window.postMessage(
      { type: "vzaps-passkey-get", requestId, publicKey },
      window.location.origin,
    );
  });
}
```

Send the returned `credential` to VZaps:

```js
await fetch(`https://api.vzaps.com/instances/${instanceId}/session/passkey/response`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-Instance-Token": instanceToken,
    "X-Client-Token": clientToken,
  },
  body: JSON.stringify({ webauthn_response: credential }),
});
```

## Publishing Checklist

1. Customize `manifest.json` and `package.json`.
2. Replace the files in `icons/` with your branded PNG icons in the required sizes.
3. Update `version` in both `manifest.json` and `package.json`.
4. Run `npm run package`.
5. Upload `releases/<package-name>-<version>.zip` to the Chrome Web Store Developer Dashboard.
6. Use the same zip for Edge Add-ons if needed.
7. Use `icons/icon-128.png` as the store icon.

Suggested Chrome Web Store justifications:

- `tabs`: opens or focuses WhatsApp Web and returns focus to the original application tab after explicit user confirmation.
- Content script on `https://*.vzaps.com/*`, `https://vzaps.com/*`, and localhost: receives pairing requests from the VZaps web application through an in-page bridge.
- Content script on `https://web.whatsapp.com/*`: runs the WebAuthn passkey confirmation required by WhatsApp (`rpId: whatsapp.com`).
- `externally_connectable`: allows the VZaps web app to call the extension directly with `chrome.runtime.sendMessage(...)` on approved VZaps origins when strict extension ID validation is enabled.

Do not claim `<all_urls>`, `host_permissions`, `scripting`, or `activeTab` for the official restricted VZaps build. The all-URLs package intentionally uses `<all_urls>` only for the application bridge content script so it can work inside any integrator frontend.

## Security Notes

- The extension does not store credentials, passkeys, tokens, or WhatsApp sessions.
- The extension only returns the WebAuthn assertion generated by the browser after explicit user confirmation.
- The API still receives the result through `POST /instances/{id}/session/passkey/response`.
