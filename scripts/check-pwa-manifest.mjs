// ビルドした dist の PWA manifest・アイコン・Service Worker を検査する（pnpm run check:pwa）。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

const dist = "dist";
const errors = [];

function read(path) {
  try {
    return readFileSync(join(dist, path));
  } catch {
    errors.push(`${path} がない`);
    return undefined;
  }
}

function pngSize(buffer) {
  const signature = "89504e470d0a1a0a";
  if (buffer.subarray(0, 8).toString("hex") !== signature) return undefined;
  return `${buffer.readUInt32BE(16)}x${buffer.readUInt32BE(20)}`;
}

const html = read("index.html")?.toString() ?? "";
const manifestPath = /<link rel="manifest" href="\/([^"]+)"/.exec(html)?.[1];
if (manifestPath === undefined)
  errors.push("index.html が manifest を参照していない");
const appleTouchIcon = /<link rel="apple-touch-icon" href="\/([^"]+)"/.exec(
  html,
)?.[1];
if (appleTouchIcon === undefined)
  errors.push("index.html が apple-touch-icon を参照していない");
else {
  const buffer = read(appleTouchIcon);
  if (buffer && pngSize(buffer) !== "180x180")
    errors.push(`${appleTouchIcon} が 180x180 の PNG ではない`);
}

const manifestText = manifestPath ? read(manifestPath)?.toString() : undefined;
const manifest = manifestText ? JSON.parse(manifestText) : {};
for (const key of ["name", "short_name", "start_url", "lang"]) {
  if (typeof manifest[key] !== "string" || manifest[key] === "")
    errors.push(`manifest の ${key} がない`);
}
if (!["standalone", "fullscreen"].includes(manifest.display))
  errors.push("manifest の display が standalone・fullscreen ではない");

const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
for (const icon of icons) {
  const buffer = read(icon.src);
  if (buffer && pngSize(buffer) !== icon.sizes)
    errors.push(`${icon.src} の大きさが manifest の ${icon.sizes} と違う`);
}
const hasIcon = (size, purpose) =>
  icons.some(
    (icon) =>
      icon.sizes === size &&
      (icon.purpose ?? "any").split(" ").includes(purpose),
  );
for (const [size, purpose] of [
  ["192x192", "any"],
  ["512x512", "any"],
  ["512x512", "maskable"],
]) {
  if (!hasIcon(size, purpose))
    errors.push(`manifest に ${size}（${purpose}）のアイコンがない`);
}

const sw = read("sw.js")?.toString();
if (sw !== undefined && !/\burl:\s*["']index\.html["']/.test(sw))
  errors.push("sw.js が index.html を事前に保存していない");

if (errors.length > 0) {
  for (const error of errors) console.error(error);
  process.exit(1);
}
console.log("PWA manifest の検査に成功した");
