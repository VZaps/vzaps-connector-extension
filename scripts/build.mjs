import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const isDev = process.argv.includes("--dev");
const isAllUrls = process.argv.includes("--all");

const localDevMatches = ["http://localhost:*/*", "http://127.0.0.1:*/*"];
const allUrlMatches = ["<all_urls>"];

async function readJson(file) {
  return JSON.parse(await readFile(file, "utf8"));
}

function withLocalDevMatches(manifest) {
  const next = structuredClone(manifest);
  next.externally_connectable.matches = [
    ...localDevMatches,
    ...next.externally_connectable.matches,
  ];
  next.content_scripts[0].matches = [...localDevMatches, ...next.content_scripts[0].matches];
  return next;
}

function withAllUrlBridge(manifest) {
  const next = structuredClone(manifest);
  next.externally_connectable = undefined;
  next.content_scripts[0].matches = allUrlMatches;
  return next;
}

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

const baseManifest = await readJson(path.join(root, "manifest.json"));
const manifest = isAllUrls
  ? withAllUrlBridge(baseManifest)
  : isDev
    ? withLocalDevMatches(baseManifest)
    : baseManifest;

await writeFile(path.join(dist, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
await cp(path.join(root, "src"), path.join(dist, "src"), { recursive: true });
await cp(path.join(root, "icons"), path.join(dist, "icons"), { recursive: true });

console.log(`Built ${isAllUrls ? "all-urls" : isDev ? "dev" : "store"} extension in ${dist}`);
