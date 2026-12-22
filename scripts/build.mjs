// Builds docs/index.html: one self-contained page (data + code inlined), ready for GitHub Pages.
import fs from "node:fs";
import { applyOverrides } from "./overrides.mjs";
import { buildMoves } from "./moves.mjs";

const cfg = JSON.parse(fs.readFileSync("league.config.json", "utf8"));
const sample = process.argv.includes("--sample"); // preview with made-up data, written to preview/ (never docs/)
const games = applyOverrides(JSON.parse(fs.readFileSync(sample ? "data/sample-games.json" : "data/games.json", "utf8")), cfg);
const teamNames = !sample && fs.existsSync("data/teamnames.json") ? JSON.parse(fs.readFileSync("data/teamnames.json", "utf8")) : {}; // team name each manager used each season
for (const [y, m] of Object.entries(cfg.teamNameOverrides ?? {})) teamNames[y] = { ...teamNames[y], ...m }; // config fixes for team names ESPN has wrong
// Players page data (pickups, drops, trades, Hall of Fame, all-time teams). Built from data/trades-raw.json
// (node scripts/fetch-trades.mjs, kept on this computer only) and saved to data/moves.json, which holds only what the
// site shows. The weekly GitHub update has no raw file, so it reuses data/moves.json instead.
let moves = null;
if (!sample && fs.existsSync("data/trades-raw.json")) {
  moves = buildMoves(JSON.parse(fs.readFileSync("data/trades-raw.json", "utf8")), games, cfg.sharedTeams, cfg.manualPlayerSeasons);
  fs.writeFileSync("data/moves.json", JSON.stringify(moves));
} else if (!sample && fs.existsSync("data/moves.json")) moves = JSON.parse(fs.readFileSync("data/moves.json", "utf8"));
const seeds = !sample && fs.existsSync("data/seeds.json") ? JSON.parse(fs.readFileSync("data/seeds.json", "utf8")) : {}; // ESPN playoff seeds by season
if (!games.length) { console.error("data/games.json is empty. Run: node scripts/fetch-espn.mjs --all"); process.exit(1); }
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
const since = cfg.since ?? Math.min(...games.map((g) => g.season));
const ww = cfg.weeklyWinner?.enabled;
// A league logo (config "logo" = path to a PNG) replaces the crest and the text wordmark in the header.
const logo = cfg.logo ? `data:image/png;base64,${fs.readFileSync(cfg.logo).toString("base64")}` : null;
const wordmark = logo ? `<img class="logo" src="${logo}" alt="${cfg.name}"><span class="wm-sub">${cfg.logoSuffix ?? ""}</span>` : cfg.name;
const html = fs.readFileSync("src/index.html", "utf8")
  .replace(/<a class="crest"[\s\S]*?<\/a>\s*/, (m) => (logo ? "" : m))
  .replace("&family=Open+Sans:wght@400;600", () => (logo ? "&family=Open+Sans:wght@400;600" : "")) // Open Sans only sets the text beside a league logo
  .replaceAll("{{WORDMARK}}", () => wordmark).replaceAll("{{NAME}}", () => cfg.name).replaceAll("{{ABBR}}", () => cfg.abbr ?? cfg.short)
  .replaceAll("{{SINCE}}", () => String(since)).replaceAll("{{FOOTER}}", () => cfg.footer)
  .replace("<!--THEME-->", () => (cfg.theme ? `<style>:root{${Object.entries(cfg.theme.vars ?? {}).map(([k, v]) => `--${k}:${v}`).join(";")}}${cfg.theme.css ?? ""}</style>` : ""))
  .replace("<!--NAV_MOVES-->", () => (moves ? `<a href="#moves">Players</a>` : ""))
  .replace("<!--NAV_WEEKLY-->", () => (ww ? `<a href="#weekly">${cfg.weeklyWinner.label ?? "Weekly winners"}s</a>` : ""))
  .replace("<!--DATA-->", () => `<script>window.LEAGUE={config:${json({ ...cfg, since })},games:${json(games)},teamNames:${json(teamNames)},seeds:${json(seeds)},moves:${json(moves)},recaps:${json(recaps)}};</script>`)
  .replace("<!--APP-->", () => `<script type="module">{\nconst { games, recaps = {} } = window.LEAGUE;\n${stats}\n${S_shim}\n${recap}\n${app}\n}</script>`);

const banner = '<div style="background:#f0b400;color:#222;text-align:center;padding:6px 10px;font:600 13px Inter,sans-serif">Preview with made-up teams and scores. Real history loads once the ESPN pull is run.</div>';
const outDir = sample ? "preview" : "docs";
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(`${outDir}/index.html`, sample ? html.replace("<header>", () => banner + "<header>") : html);
console.log(`${outDir}/index.html — ${(html.length / 1024).toFixed(0)} KB, ${games.length} games, ${Object.keys(recaps).length} AI recaps`);
