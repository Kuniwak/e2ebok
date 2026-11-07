// fonts.json に固定したフォントを fonts/ に取得し、SHA-256 を検証する。
// 取得済みでハッシュが一致するファイルはダウンロードしない。
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const bookDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const fontsDir = join(bookDir, "fonts");
const lock = JSON.parse(readFileSync(join(bookDir, "fonts.json"), "utf8"));
mkdirSync(fontsDir, { recursive: true });

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

// file を指定した項目は、その名前で保存する（可変フォントのファイル名にある [wght] を避けるため）
for (const { path, file, sha256: expected } of lock.fonts) {
  const dest = join(fontsDir, file ?? basename(path));
  if (existsSync(dest) && sha256(readFileSync(dest)) === expected) continue;

  const url = `https://raw.githubusercontent.com/google/fonts/${lock.commit}/${path.split("/").map(encodeURIComponent).join("/")}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const actual = sha256(buf);
  if (actual !== expected) {
    throw new Error(`${basename(dest)}: SHA-256 が一致しません（期待 ${expected}、実際 ${actual}）`);
  }
  writeFileSync(dest, buf);
  console.log(`fetch-fonts: ${basename(dest)} を取得しました`);
}
console.log(`fetch-fonts: ${lock.fonts.length} 書体を検証しました`);
