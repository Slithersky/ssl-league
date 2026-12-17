// One-time import: turns the Game Log tab (CSV) into data/games.json.
// Usage: node scripts/import-sheet.mjs data/_gamelog_raw.csv
import fs from "node:fs";

const src = process.argv[2] ?? "data/_gamelog_raw.csv";

// Minimal CSV parser (handles quoted fields with commas).
function parseCSV(text) {
  const rows = [];
  let row = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (c !== "\r") field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// Game Log columns (0-based):
// 8 Year, 9 Week, 10 Team 1, 11 Team 2, 12 Team 1 Score, 13 Team 2 Score,
// 14 Reg. Season, 15 Playoffs, 16 Consolation, 17 Final Seeding Game,
// 18 Team 1 Finish, 20 Team 2 Finish
const games = [];
for (const r of parseCSV(fs.readFileSync(src, "utf8"))) {
  const season = Number(r[8]);
  if (!season || !r[10] || !r[11] || r[12] === "" || r[13] === "") continue; // header / unplayed
  const type = r[14] === "1" ? "regular" : r[15] === "1" ? "playoff" : r[16] === "1" ? "consolation" : null;
  if (!type) throw new Error(`No game type for row: ${r.slice(8, 18)}`);
  const g = {
    season,
    week: Number(r[9]),
    type,
    team1: r[10].trim(),
    team2: r[11].trim(),
    score1: Number(r[12]),
    score2: Number(r[13]),
  };
  if (r[17]) {
    g.placementGame = Number(r[17]); // 1 = championship, 3 = 3rd place, 9 = Sacko, ...
    g.finish1 = Number(r[18]);
    g.finish2 = Number(r[20]);
  }
  games.push(g);
}

games.sort((a, b) => a.season - b.season || a.week - b.week);
fs.writeFileSync("data/games.json", JSON.stringify(games, null, 1));
console.log(`Wrote ${games.length} games (${games[0].season}–${games.at(-1).season}, through week ${games.at(-1).week})`);
