// 入稿用 PDF の文字をすべてアウトライン化（パス化）する。
// 源ノ明朝は Chromium から Type 3 フォントとして埋め込まれ、印刷所で断られることがあるため。
//
// 使い方: node scripts/outline.mjs <入力 PDF> <出力 PDF>
// 必要なもの: Ghostscript（gs）、Poppler（pdfinfo, pdffonts）
//
// 変換後に次を検証し、満たさなければ失敗する（壊れた PDF を成功扱いで出さないため）。
// - ページ数が変わっていない
// - フォントが 1 つも残っていない
// - 各ページの TrimBox と BleedBox が変換前と同じ（Ghostscript は用紙の原点を 0 に正規化するので、
//   MediaBox の原点からの相対位置で比べる）
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error("使い方: node scripts/outline.mjs <入力 PDF> <出力 PDF>");
  process.exit(2);
}

// 標準エラーには Chromium 由来の PDF に対する無害な警告が大量に出るので捨てる
const run = (cmd, args) =>
  execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

// pdfinfo -box の出力から、ページ数と、ページごとの TrimBox・BleedBox（MediaBox の原点からの相対座標）を取り出す
const inspect = (pdf) => {
  const pages = Number(run("pdfinfo", [pdf]).match(/^Pages:\s+(\d+)/m)[1]);
  const boxes = {};
  for (const line of run("pdfinfo", ["-box", "-f", "1", "-l", String(pages), pdf]).split("\n")) {
    const m = line.match(/^Page\s+(\d+)\s+(MediaBox|TrimBox|BleedBox):\s+(.*)$/);
    if (m) (boxes[m[1]] ??= {})[m[2]] = m[3].trim().split(/\s+/).map(Number);
  }
  const relative = Object.entries(boxes).map(([page, { MediaBox: [ox, oy], TrimBox, BleedBox }]) => ({
    page,
    TrimBox: TrimBox.map((v, i) => v - (i % 2 === 0 ? ox : oy)),
    BleedBox: BleedBox.map((v, i) => v - (i % 2 === 0 ? ox : oy)),
  }));
  return { pages, boxes: relative };
};
const sameBoxes = (a, b) =>
  a.length === b.length &&
  a.every((p, i) =>
    ["TrimBox", "BleedBox"].every((k) => p[k].every((v, j) => Math.abs(v - b[i][k][j]) < 0.05)),
  );

const before = inspect(input);

run("gs", [
  "-q",
  "-dSAFER",
  "-dBATCH",
  "-dNOPAUSE",
  "-sDEVICE=pdfwrite",
  "-dNoOutputFonts", // 文字をパスとして出力する
  "-dAutoRotatePages=/None",
  "-dCompatibilityLevel=1.6",
  `-sOutputFile=${output}`,
  input,
]);

const after = inspect(output);
const fonts = run("pdffonts", [output]).split("\n").slice(2).filter((l) => l.trim());
const errors = [];
if (after.pages !== before.pages) errors.push(`ページ数が変わりました（${before.pages} → ${after.pages}）`);
if (fonts.length > 0) errors.push(`フォントが ${fonts.length} 件残っています`);
if (!sameBoxes(before.boxes, after.boxes)) {
  errors.push("TrimBox または BleedBox が変換前と一致しません");
}
if (errors.length > 0) {
  console.error(`outline: ${output} の検証に失敗しました\n- ${errors.join("\n- ")}`);
  rmSync(output, { force: true }); // 不完全な入稿用 PDF を残さない
  process.exit(1);
}
console.log(`outline: ${after.pages} ページの文字をアウトライン化しました → ${output}`);
