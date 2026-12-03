// Erzeugt nach dem Build out/sw.js mit einer vollständigen Precache-Liste,
// damit die App inklusive OCR- und Scanner-Engine komplett offline läuft.
import { readdirSync, statSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "out");

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const hash = createHash("sha1");
const urls = [];
for (const file of walk(outDir)) {
  const rel = relative(outDir, file).split(sep).join("/");
  if (rel === "sw.js" || rel.endsWith(".map")) continue;
  // Optionale Dateien (arabische Erkennung) erst bei Bedarf laden – danach landen sie im Laufzeit-Cache
  if (rel.endsWith("ara.traineddata.gz") || rel.startsWith("vendor/fonts/")) continue;
  let url = "/" + rel;
  if (rel === "index.html") url = "/";
  else if (rel.endsWith("/index.html")) url = "/" + rel.slice(0, -"index.html".length);
  urls.push(url);
  hash.update(rel);
  hash.update(readFileSync(file));
}
urls.sort();
const version = hash.digest("hex").slice(0, 12);
const template = readFileSync(join(root, "scripts", "sw-template.js"), "utf8");
const sw = template
  .replace("__VERSION__", version)
  .replace("__PRECACHE__", JSON.stringify(urls));
writeFileSync(join(outDir, "sw.js"), sw);
console.log(`[generate-sw] sw.js mit ${urls.length} Dateien erzeugt (Version ${version}).`);
