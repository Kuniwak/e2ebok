// fonts.json に固定したフォントを fonts/ に取得し、SHA-256 を検証する。
// 取得済みでハッシュが一致するファイルはダウンロードしない。
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const bookDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const fontsDir = join(bookDir, "fonts");
const lock = JSON.parse(readFileSync(join(bookDir, "fonts.json"), "utf8"));
mkdirSync(fontsDir, { recursive: true });

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

for (const { url, file, sha256: expected } of lock.fonts) {
  const dest = join(fontsDir, file);
  if (existsSync(dest) && sha256(readFileSync(dest)) === expected) continue;

  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const actual = sha256(buf);
  if (actual !== expected) {
    throw new Error(`${file}: SHA-256 が一致しません（期待 ${expected}、実際 ${actual}）`);
  }
  writeFileSync(dest, buf);
  console.log(`fetch-fonts: ${file} を取得しました`);
}
console.log(`fetch-fonts: ${lock.fonts.length} 書体を検証しました`);
