(function () {
  if (globalThis.__vzapsPasskeyMainLoaded) {
    return;
  }
  globalThis.__vzapsPasskeyMainLoaded = true;

  function base64UrlToBuffer(value) {
    const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }

  function bufferToBase64Url(value) {
    const bytes = new Uint8Array(value);
    let binary = "";
    bytes.forEach((byte) => {
      binary += String.fromCharCode(byte);
    });
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  async function runWebAuthn(inputPublicKey) {
    const publicKeyOptions = {
      challenge: base64UrlToBuffer(inputPublicKey.challenge),
      timeout: inputPublicKey.timeout,
      rpId: inputPublicKey.rpId,
      allowCredentials: (inputPublicKey.allowCredentials || []).map((credential) => ({
        id: base64UrlToBuffer(credential.id),
        type: credential.type,
        transports: credential.transports,
      })),
      userVerification: inputPublicKey.userVerification,
      extensions: inputPublicKey.extensions,
    };

    const credential = await navigator.credentials.get({ publicKey: publicKeyOptions });
    if (!credential || credential.type !== "public-key") {
      throw new Error("Passkey confirmation was not completed");
    }
    if (typeof credential.toJSON === "function") {
      return credential.toJSON();
    }

    const response = credential.response;
    return {
      id: credential.id,
      rawId: bufferToBase64Url(credential.rawId),
      type: credential.type,
      response: {
        clientDataJSON: bufferToBase64Url(response.clientDataJSON),
        authenticatorData: bufferToBase64Url(response.authenticatorData),
        signature: bufferToBase64Url(response.signature),
        userHandle: response.userHandle ? bufferToBase64Url(response.userHandle) : null,
      },
    };
  }

  window.addEventListener("vzaps-passkey-run", async (event) => {
    const detail = event.detail || {};
    const requestId = detail.requestId;

    try {
      const credential = await runWebAuthn(detail.publicKey);
      window.dispatchEvent(
        new CustomEvent("vzaps-passkey-result", {
          detail: { requestId, credential },
        }),
      );
    } catch (error) {
      window.dispatchEvent(
        new CustomEvent("vzaps-passkey-result", {
          detail: {
            requestId,
            error: error && error.message ? error.message : String(error),
          },
        }),
      );
    }
  });
})();
