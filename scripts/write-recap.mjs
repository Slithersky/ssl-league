// Writes data/recaps/<season>-w<week>.json for the latest week (or: node scripts/write-recap.mjs 2026 13).
// With ANTHROPIC_API_KEY set, Claude writes the narrative from the facts; otherwise the built-in writer does.
import fs from "node:fs";
import { applyOverrides } from "./overrides.mjs";
const cfg = JSON.parse(fs.readFileSync("league.config.json", "utf8"));
globalThis.LEAGUE = { config: cfg }; // recap.js reads the league name from here
const { weekFacts, writeRecap, latestWeek } = await import("../src/recap.js");

const games = applyOverrides(JSON.parse(fs.readFileSync("data/games.json", "utf8")), cfg);
const [s, w] = process.argv.slice(2).map(Number);
const { season, week } = s && w ? { season: s, week: w } : latestWeek(games);
const out = `data/recaps/${season}-w${String(week).padStart(2, "0")}.json`;
fs.mkdirSync("data/recaps", { recursive: true });
if (fs.existsSync(out) && !process.argv.includes("--force")) {
  const existing = JSON.parse(fs.readFileSync(out, "utf8"));
  // A built-in recap gets upgraded once an API key is available; an AI one is kept.
  if (existing.author !== "built-in" || !process.env.ANTHROPIC_API_KEY) {
    console.log(`${out} already exists (use --force to rewrite)`);
    process.exit(0);
  }
}

const facts = weekFacts(games, season, week);
let recap = writeRecap(facts);

const PROMPT = `You're the columnist for ${cfg.name}, a fantasy football league of ten friends. Write this week's recap.

Voice: a sharp, funny sports columnist writing for people who all know each other. Confident, specific, a little trash talk — the kind friends give each other, never cruel. Vary your sentence rhythm. Have opinions.

Rules:
- Use ONLY the facts provided. Never invent players, injuries, trades, quotes, or numbers. You may do simple arithmetic on the numbers given.
- Don't open with the closest game by default. Lead with the week's best storyline — an upset, a record-book entry, a streak, playoff stakes, a lopsided rivalry — whatever is genuinely most interesting.
- Cover every matchup, but not with equal weight: 2–4 sentences for the big stories, one punchy line for the rest. Weave in context (season records, last meeting, all-time series, streaks, scoring rank) rather than listing stats.
- Avoid stock phrases like "came down to the wire," "ran off the field," "rolling," "a tale of two," "when the dust settled." No emoji, no headers, no bullet points.
- End with the standings or playoff picture and one line looking ahead.
- 350–500 words. Title: short and punchy, specific to this week (no "Week N Recap").

Return only JSON: {"title": "...", "body": "...paragraphs separated by blank lines..."}

FACTS:
`;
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
          content: PROMPT + JSON.stringify(facts, null, 1),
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
