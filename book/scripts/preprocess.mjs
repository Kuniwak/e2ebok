// blog.md を製本用の Markdown に変換する。
// - 手書きの目次を取り除く（Vivliostyle が目次を自動生成する）
// - PlantUML のコードブロックを SVG に描画してインラインで埋め込む
// - 脚注を紙面下部に出すため、インラインの <span class="footnote"> に展開する
// - 画像ディレクトリとフォントをコピーする
// - edition.json と git のタグ（v<版>.<刷>）から扉と奥付を作る
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const bookDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const rootDir = join(bookDir, "..");
const buildDir = join(bookDir, "build");

rmSync(buildDir, { recursive: true, force: true });
mkdirSync(join(buildDir, "images"), { recursive: true });
cpSync(join(rootDir, "images"), join(buildDir, "images"), { recursive: true });
// フォントは scripts/fetch-fonts.mjs が fonts/ に取得したものを使う
cpSync(join(bookDir, "fonts"), join(buildDir, "fonts"), { recursive: true });

let md = readFileSync(join(rootDir, "blog.md"), "utf8");

// 1. 手書きの目次（先頭の「# 目次」から次の章見出しまで）を削除する
md = md.replace(/^# 目次\n[\s\S]*?(?=^# )/m, "");

// 2. PlantUML ブロックを SVG に描画し、HTML にインラインで埋め込む。
//    <img> で参照すると SVG 内の文字がシステムフォントで描かれるため、
//    インライン化して本文と同じ @font-face のフォントを CSS で当てる。
//    PLANTUML_JAR が指定されていれば java -jar で、なければ plantuml コマンドで描画する。
//
//    図の文字幅は PlantUML（Java）が計算し、SVG は textLength でその幅に文字を合わせる。
//    そのため、Java が幅を計る書体と紙面で描く書体を同じフォントファイル
//    （fonts/NotoSansJP-{Regular,Bold}.otf、CSS では "Diagram Sans"）にそろえる。
//    Java はインストール済みのフォントしか使えないので、この 2 書体を OS にインストールしておく必要がある。
const DIAGRAM_FONT = "Noto Sans JP";
const plantumlCommand = (args) =>
  process.env.PLANTUML_JAR
    ? ["java", ["-Djava.awt.headless=true", "-jar", process.env.PLANTUML_JAR, ...args]]
    : ["plantuml", args];
const plantuml = (src) => {
  // 配置は PlantUML 内蔵の smetana で計算する（Graphviz の版に左右されない）
  const [cmd, args] = plantumlCommand(["-tsvg", "-pipe", "-charset", "UTF-8", "-Playout=smetana"]);
  return execFileSync(cmd, args, { input: src }).toString("utf8");
};
{
  const [cmd, args] = plantumlCommand(["-printfonts"]);
  const fonts = execFileSync(cmd, args, { stdio: ["ignore", "pipe", "ignore"] }).toString("utf8");
  if (!fonts.includes(`family=${DIAGRAM_FONT},`)) {
    const msg =
      `PlantUML（Java）から書体「${DIAGRAM_FONT}」が見つかりません。図の文字幅が正しく計算されません。\n` +
      `  fonts/NotoSansJP-Regular.otf と fonts/NotoSansJP-Bold.otf を OS にインストールしてください` +
      `（macOS: ~/Library/Fonts、Linux: ~/.local/share/fonts に置いて fc-cache -f）。`;
    // CI では正式な出力を作るので失敗させる。手元では警告にとどめる
    if (process.env.CI) throw new Error(msg);
    console.warn(`warning: ${msg}`);
  }
}
let fig = 0;
md = md.replace(/^```plantuml\n([\s\S]*?)^```\n/gm, (_, src) => {
  fig += 1;
  const prefix = `fig${String(fig).padStart(2, "0")}-`;
  // 図ごとの書体指定を取り除き、計測用の書体に差し替える
  const source = src
    .replace(/^\s*skinparam\s+defaultFontName\b.*\n/gm, "")
    .replace(/^(@start\w+.*\n)/m, `$1skinparam defaultFontName "${DIAGRAM_FONT}"\n`);
  const svg = plantuml(source)
    .replace(/<\?[^?]*\?>/g, "") // XML 宣言と <?plantuml ...?> を除く
    .replace(/<!--[\s\S]*?-->/g, "")
    // ルート要素の固定サイズを外して幅を版面に合わせる。
    // インライン SVG は height: auto だと既定の高さになるため、viewBox から縦横比を明示する。
    .replace(/<svg\b[^>]*>/, (tag) => {
      const [, , w, h] = tag.match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number);
      return tag
        .replace(/\s(width|height|style|preserveAspectRatio)="[^"]*"/g, "")
        .replace(/^<svg/, `<svg style="aspect-ratio: ${w} / ${h}"`);
    })
    .replace(/\sid="([^"]+)"/g, ` id="${prefix}$1"`)
    .replace(/\n/g, " ");
  return `<figure class="diagram">${svg}</figure>\n`;
});

// 3. 脚注を展開する（コードブロックとインラインコード内は対象外）
const defs = new Map();
md = md.replace(/^\[\^([^\]]+)\]:[ \t]*(.*)\n?/gm, (_, id, body) => {
  defs.set(id, body.trim());
  return "";
});
const used = new Set();
const segments = md.split(/(^```[\s\S]*?^```$|`[^`\n]*`)/m);
md = segments
  .map((seg, i) => {
    if (i % 2 === 1) return seg; // コード
    return seg.replace(/\[\^([^\]]+)\]/g, (whole, id) => {
      if (!defs.has(id)) return whole;
      used.add(id);
      return `<span class="footnote">${defs.get(id)}</span>`;
    });
  })
  .join("");
for (const id of defs.keys()) {
  if (!used.has(id)) console.warn(`warning: 脚注 [^${id}] は本文から参照されていません`);
}

// 4. 文献引用 [Hoare 1985; Roscoe 2010] を参考文献リストへのリンクにする。
//    参考文献リストの項目「- **[Hoare 1985]** ...」にアンカーを付け、
//    本文中の角括弧のうち、中身がすべて既知の文献キーであるものだけを変換する。
const refId = (key) => `ref-${key.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
const bibEntry = /^(\s*[-*] )\*\*\[([^\]]+)\]\*\*/gm;
const bibKeys = new Set([...md.matchAll(bibEntry)].map((m) => m[2]));
let citations = 0;
const unknown = new Set();
md = md
  .split(/(^```[\s\S]*?^```$|`[^`\n]*`|<svg[\s\S]*?<\/svg>)/m)
  .map((seg, i) => {
    if (i % 2 === 1) return seg; // コードと図
    return seg.replace(/(?<![\*!\]])\[([^\[\]\n]+)\](?![(:])/g, (whole, inner) => {
      const keys = inner.split(";").map((k) => k.trim());
      if (!keys.every((k) => /\s\d{4}[a-z]?$/.test(k))) return whole; // 文献引用の形ではない
      if (!keys.every((k) => bibKeys.has(k))) {
        keys.filter((k) => !bibKeys.has(k)).forEach((k) => unknown.add(k));
        return whole;
      }
      citations += keys.length;
      const links = keys.map((k) => `<a class="cite" href="#${refId(k)}">${k}</a>`);
      return `[${links.join("; ")}]`;
    });
  })
  .join("");
// リスト側の項目「**[Key]**」は引用の正規表現の対象外（直前が *）なので、最後にアンカーを付ける
md = md.replace(
  bibEntry,
  (_, bullet, key) => `${bullet}<strong class="bib-key" id="${refId(key)}">[${key}]</strong>`,
);
for (const k of unknown) console.warn(`warning: 文献 [${k}] が参考文献リストにありません`);

writeFileSync(join(buildDir, "blog.md"), md);

// 5. 扉と奥付を作る。書名・著者は edition.json から、版の履歴は git のタグから取る。
//    タグ v<版>.<刷>（例: v1.1 = 初版第1刷、v1.2 = 初版第2刷、v2.1 = 第2版第1刷）を打ったコミットが
//    その版の原稿で、タグの日付が発行日になる。奥付には HEAD までに打たれたタグをすべて載せる。
const edition = JSON.parse(readFileSync(join(bookDir, "edition.json"), "utf8"));
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const jaDate = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${y}年${m}月${d}日`;
};
const git = (...args) =>
  execFileSync("git", args, { cwd: rootDir, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
const lines = (s) => s.split("\n").filter(Boolean);
const TAG = /^v([1-9]\d*)\.([1-9]\d*)$/;
const editionLabel = ({ edition: e, printing: p }) => `${e === 1 ? "初版" : `第${e}版`}第${p}刷`;
const history = lines(
  git("for-each-ref", "--merged=HEAD", "--format=%(refname:short) %(creatordate:short)", "refs/tags/v*"),
)
  .map((l) => l.split(" "))
  .filter(([tag]) => TAG.test(tag))
  .map(([tag, date]) => {
    const [, e, p] = tag.match(TAG).map(Number);
    return { tag, edition: e, printing: p, date };
  })
  .sort((a, b) => a.edition - b.edition || a.printing - b.printing);
const sha = git("rev-parse", "--short=7", "HEAD");
// 手元で未コミットの変更（ビルド成果物を除く）があれば印を付ける
const dirty = git("status", "--porcelain", "--", ".", ":!book/build", ":!book/dist") !== "";
const releaseTag = lines(git("tag", "--points-at", "HEAD")).filter((t) => TAG.test(t)).at(-1);
const release = releaseTag && !dirty ? history.find((h) => h.tag === releaseTag) : undefined;
// CI でタグから発行するときは、確かにそのタグの原稿から作っていることを確かめる
if (process.env.BOOK_RELEASE_TAG && process.env.BOOK_RELEASE_TAG !== release?.tag) {
  throw new Error(
    `タグ ${process.env.BOOK_RELEASE_TAG} から発行しようとしましたが、HEAD はこのタグの原稿ではありません` +
      `（タグは v<版>.<刷> の形、例: v1.2）。`,
  );
}
// どの原稿から作ったかを追えるよう、コミットを記す。発行版でなければその旨も記す
const commit = release ? sha : `${sha}（${dirty ? "未コミットの変更あり" : "未発行の原稿"}）`;
const label = release ? editionLabel(release) : "未発行の原稿";
const firstYear = (history[0]?.date ?? new Date().toISOString()).slice(0, 4);
writeFileSync(join(buildDir, "edition-label.txt"), `${label}\n`);

writeFileSync(
  join(buildDir, "title.md"),
  `<div class="titlepage">

<p class="book-title">${esc(edition.title)}</p>

<p class="book-author">${esc(edition.author)}</p>

</div>
`,
);
writeFileSync(
  join(buildDir, "colophon.md"),
  `<section class="colophon">

<p class="colophon-title">${esc(edition.title)}</p>

<table class="colophon-history">
${history
  .map((h) => `<tr><td>${jaDate(h.date)}</td><td>${editionLabel(h)}発行</td></tr>`)
  .join("\n")}
</table>

<table class="colophon-info">
<tr><th>著者</th><td>${esc(edition.author)}</td></tr>
<tr><th>ビルド</th><td><code>${esc(commit)}</code></td></tr>
</table>

<p class="colophon-copyright">© ${firstYear} ${esc(edition.author)}</p>

</section>
`,
);
console.log(
  `preprocess: ${release ? `${label}（${sha}）` : commit}、図 ${fig} 点、脚注 ${used.size} 件、文献引用 ${citations} 件（文献 ${bibKeys.size} 件）を変換しました`,
);
