import { access, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const isDev = process.argv.includes("--dev");
const isAllUrls = process.argv.includes("--all");
const shouldReadDist = isDev || isAllUrls;
const manifestPath = path.join(root, shouldReadDist ? "dist/manifest.json" : "manifest.json");

let manifest;
try {
  manifest = JSON.parse(await readFile(manifestPath, "utf8"));
} catch {
  manifest = JSON.parse(await readFile(path.join(root, "manifest.json"), "utf8"));
}

const requiredFiles = [
  "manifest.json",
  manifest.background.service_worker,
  ...manifest.content_scripts.flatMap((script) => script.js),
  ...Object.values(manifest.icons),
];

for (const file of requiredFiles) {
  await access(path.join(root, file));
}

if (manifest.manifest_version !== 3) {
  throw new Error("Manifest must use version 3");
}

if (manifest.host_permissions?.length) {
  throw new Error("Avoid host_permissions; use manifest content_scripts on specific origins instead");
}

const allMatches = [
  ...(manifest.externally_connectable?.matches || []),
  ...manifest.content_scripts.flatMap((script) => script.matches || []),
];

if (!isAllUrls && allMatches.some((match) => match === "<all_urls>" || match === "*://*/*")) {
  throw new Error("Avoid <all_urls>; declare explicit VZaps and WhatsApp Web matches instead");
}

if (!isDev) {
  for (const match of allMatches) {
    if (/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(match)) {
      throw new Error(
        `Store manifest must not include localhost matches (${match}). Use npm run build:dev for local testing.`,
      );
    }
  }
}

const whatsappMatches = allMatches.filter((match) => match.includes("web.whatsapp.com"));
if (whatsappMatches.length === 0) {
  throw new Error("Missing WhatsApp Web content script matches");
}

const allowedPermissions = new Set(["tabs"]);
for (const permission of manifest.permissions || []) {
  if (!allowedPermissions.has(permission)) {
    throw new Error(`Unexpected permission: ${permission}`);
  }
}

console.log(`Extension manifest and referenced files are valid (${isAllUrls ? "all-urls" : isDev ? "dev" : "store"})`);
