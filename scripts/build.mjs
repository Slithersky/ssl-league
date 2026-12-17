// Builds docs/index.html: one self-contained page (data + code inlined), ready for GitHub Pages.
import fs from "node:fs";

const games = JSON.parse(fs.readFileSync("data/games.json", "utf8"));
const recaps = {};
if (fs.existsSync("data/recaps"))
  for (const f of fs.readdirSync("data/recaps").filter((f) => f.endsWith(".json"))) {
    const r = JSON.parse(fs.readFileSync(`data/recaps/${f}`, "utf8"));
    if (r.author !== "built-in") recaps[f.replace(".json", "")] = { title: r.title, body: r.body }; // built-in ones are regenerated live
  }

// Inline the three modules into one script: drop import lines and export keywords.
const strip = (f) => fs.readFileSync(f, "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "");
const stats = strip("src/stats.js");
const recap = strip("src/recap.js");
const app = strip("src/app.js").replace(/^const \{ games, recaps = \{\} \} = window\.LEAGUE;$/m, "");
const S_shim = "const S = { " + [...stats.matchAll(/^(?:function|const) (\w+)/gm)].map((m) => m[1]).join(", ") + " };";

const json = (o) => JSON.stringify(o).replace(/</g, "\\u003c");
const html = fs.readFileSync("src/index.html", "utf8")
  .replace("<!--DATA-->", () => `<script>window.LEAGUE={games:${json(games)},recaps:${json(recaps)}};</script>`)
  .replace("<!--APP-->", () => `<script type="module">{\nconst { games, recaps = {} } = window.LEAGUE;\n${stats}\n${S_shim}\n${recap}\n${app}\n}</script>`);

fs.mkdirSync("docs", { recursive: true });
fs.writeFileSync("docs/index.html", html);
console.log(`docs/index.html — ${(html.length / 1024).toFixed(0)} KB, ${games.length} games, ${Object.keys(recaps).length} AI recaps`);
