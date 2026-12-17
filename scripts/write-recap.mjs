// Writes data/recaps/<season>-w<week>.json for the latest week (or: node scripts/write-recap.mjs 2026 13).
// With ANTHROPIC_API_KEY set, Claude writes the narrative from the facts; otherwise the built-in writer does.
import fs from "node:fs";
import { weekFacts, writeRecap, latestWeek } from "../src/recap.js";

const games = JSON.parse(fs.readFileSync("data/games.json", "utf8"));
const [s, w] = process.argv.slice(2).map(Number);
const { season, week } = s && w ? { season: s, week: w } : latestWeek(games);
const out = `data/recaps/${season}-w${String(week).padStart(2, "0")}.json`;
fs.mkdirSync("data/recaps", { recursive: true });
if (fs.existsSync(out) && !process.argv.includes("--force")) {
  console.log(`${out} already exists (use --force to rewrite)`);
  process.exit(0);
}

const facts = weekFacts(games, season, week);
let recap = writeRecap(facts);
let author = "built-in";

if (process.env.ANTHROPIC_API_KEY) {
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: "claude-sonnet-5-5",
        max_tokens: 1500,
        messages: [{
          role: "user",
          content:
            `You write the weekly recap for the SSL, a 10-person fantasy football league of friends that has existed since 2017. ` +
            `Write it like a fun sports column: narrative, a little trash talk, but never mean-spirited. 300–450 words. ` +
            `Use ONLY the facts below — do not invent players, injuries or numbers. Lead with the best storyline (upsets, nail-biters, streaks, record-book entries), ` +
            `cover every matchup at least briefly, and end with the standings picture.\n\n` +
            `Return JSON: {"title": "...", "body": "...paragraphs separated by blank lines..."}\n\nFACTS:\n${JSON.stringify(facts, null, 1)}`,
        }],
      }),
    });
    const j = await res.json();
    const text = j.content?.[0]?.text ?? "";
    const parsed = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    if (parsed.title && parsed.body) { recap = parsed; author = "claude"; }
  } catch (e) {
    console.warn("AI recap failed, using built-in writer:", e.message);
  }
}

fs.writeFileSync(out, JSON.stringify({ season, week, ...recap, author, facts }, null, 1));
console.log(`Wrote ${out} (${author})`);
