// @ts-check
import { readFileSync } from "node:fs";
import { defineConfig } from "@vivliostyle/cli";

// 書名・著者は edition.json から読む（扉・奥付と同じ情報源）
const edition = JSON.parse(readFileSync(new URL("./edition.json", import.meta.url), "utf8"));

// BOOK_TARGET=print のときは入稿用（見開き・右起こし・トンボと塗り足し）を出力する。
// 入稿用の差分は、紙面が theme/print.css、文字のアウトライン化が scripts/outline.mjs にある。
// 入稿用はここではアウトライン化前の中間ファイル（dist/tmp/）を出力し、outline.mjs が dist/ に仕上げる。
const print = process.env.BOOK_TARGET === "print";

// BOOK_FONTS で書体の組み合わせを選ぶ（theme/fonts-*.css）。
// 明示したときは、見比べられるよう出力ファイル名に組み合わせ名を付ける。
// 現在は源ノ明朝・源ノ角ゴシック（noto）のみ。手元専用の書体（リュウミンなど）を試すときは
// theme/fonts-<名前>.css を足してここに名前を加える。
const fontSets = ["noto"];
const fonts = process.env.BOOK_FONTS ?? "noto";
if (!fontSets.includes(fonts)) {
  throw new Error(`BOOK_FONTS は ${fontSets.join(" / ")} のいずれかを指定してください: ${fonts}`);
}
const suffix = process.env.BOOK_FONTS ? `-${fonts}` : "";

const theme = [
  `./theme/fonts-${fonts}.css`,
  "./theme/book.css",
  ...(print ? ["./theme/print.css"] : []),
];

export default defineConfig({
  title: edition.title,
  author: edition.author,
  language: "ja",
  size: "JIS-B5",
  theme,
  entryContext: "./build",
  entry: [
    "title.md",
    { rel: "contents" },
    "blog.md",
    "colophon.md",
  ],
  toc: {
    title: "目次",
    htmlPath: "toc.html",
    sectionDepth: 2,
  },
  // 数式はビルド時に MathML へ変換する（実行時に MathJax を CDN から読み込まない）
  vfm: {
    math: true,
    mathRenderer: "mathml",
  },
  output: print ? `./dist/tmp/e2ebok-print-text${suffix}.pdf` : `./dist/e2ebok${suffix}.pdf`,
});
