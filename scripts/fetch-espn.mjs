// Pulls completed matchups from ESPN and merges them into data/games.json.
//
// Usage:
//   node scripts/fetch-espn.mjs              → update the current season
//   node scripts/fetch-espn.mjs 2026         → update a specific season
//   node scripts/fetch-espn.mjs 2026 --discover → just print ESPN teams/owners (to fill in data/owners.json)
//
// Private league: needs two cookies from a logged-in browser, passed as env vars
// (GitHub → repo Settings → Secrets and variables → Actions):
//   ESPN_S2  and  ESPN_SWID
import fs from "node:fs";

const LEAGUE_ID = process.env.ESPN_LEAGUE_ID ?? "1864272";
const args = process.argv.slice(2);
const season = Number(args.find((a) => /^\d{4}$/.test(a))) || guessSeason();
const discover = args.includes("--discover");

function guessSeason() {
  const now = new Date();
  // NFL season year = the year it started; Jan–Feb games belong to the previous year.
  return now.getMonth() < 2 ? now.getFullYear() - 1 : now.getFullYear();
}

async function espn(views) {
  const url =
    `https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/${season}` +
    `/segments/0/leagues/${LEAGUE_ID}?` + views.map((v) => `view=${v}`).join("&");
  // Clean up pasted values: strip spaces, tabs, line breaks, quotes and any other invisible characters.
  const clean = (v = "") => v.replace(/[^\x21-\x7E]/g, "").replace(/^["']+|["']+$/g, "").replace(/;$/, "");
  const s2 = clean(process.env.ESPN_S2);
  let swid = clean(process.env.ESPN_SWID);
  if (!s2 || !swid) throw new Error("Missing ESPN_S2 / ESPN_SWID (league is private). Re-run the two `read -rs` lines.");
  if (!swid.startsWith("{")) swid = `{${swid}}`; // braces sometimes get left off when copying
  const problems = [];
  if (!/^\{[0-9A-F-]{36}\}$/i.test(swid)) problems.push(`SWID should look like {XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX} (38 characters) — yours is ${swid.length} characters`);
  if (s2.length < 100) problems.push(`espn_s2 should be a few hundred characters long — yours is ${s2.length}. It may not have copied in full`);
  if (problems.length) throw new Error("Cookie values look wrong:\n  - " + problems.join("\n  - "));
  const res = await fetch(url, { headers: { Cookie: `espn_s2=${s2}; SWID=${swid}` } });
  if (!res.ok) throw new Error(`ESPN returned ${res.status}. If 401, the cookies have expired — grab fresh ones.`);
  return res.json();
}

const data = await espn(["mTeam", "mMatchupScore", "mSettings"]);
const memberName = Object.fromEntries((data.members ?? []).map((m) => [m.id, `${m.firstName} ${m.lastName}`.trim()]));

if (discover) {
  console.log(`ESPN teams for ${season}:`);
  for (const t of data.teams) {
    const owners = (t.owners ?? []).map((o) => memberName[o] ?? o).join(" & ");
    console.log(`  teamId ${t.id}: "${t.name ?? `${t.location} ${t.nickname}`}" — owners: ${owners}`);
  }
  console.log(`\nAdd each teamId to data/owners.json → "byTeamId": { "<id>": "<name used in the sheet>" }`);
  process.exit(0);
}

// teamId → league name (as used in the sheet). Season overrides handle shared/changed teams.
const owners = JSON.parse(fs.readFileSync("data/owners.json", "utf8"));
const nameFor = (teamId) => {
  const n = owners.overrides?.[season]?.[teamId] ?? owners.byTeamId?.[teamId];
  if (!n) throw new Error(`teamId ${teamId} not in data/owners.json — run with --discover`);
  return n;
};

const regWeeks = data.settings?.scheduleSettings?.matchupPeriodCount;
const typeOf = (m) =>
  m.playoffTierType === "NONE" || (!m.playoffTierType && m.matchupPeriodId <= regWeeks)
    ? "regular"
    : m.playoffTierType === "WINNERS_BRACKET" ? "playoff" : "consolation";

const fetched = [];
for (const m of data.schedule ?? []) {
  if (!m.home || !m.away) continue; // bye
  if (m.winner === "UNDECIDED") continue; // not final yet
  fetched.push({
    season,
    week: m.matchupPeriodId,
    type: typeOf(m),
    team1: nameFor(m.home.teamId),
    team2: nameFor(m.away.teamId),
    score1: Math.round(m.home.totalPoints * 100) / 100,
    score2: Math.round(m.away.totalPoints * 100) / 100,
    _ids: [m.home.teamId, m.away.teamId],
  });
}

// Once the season is over, ESPN knows final places → mark the final-week placement games.
const finalRank = Object.fromEntries(data.teams.map((t) => [t.id, t.rankCalculatedFinal]));
const seasonOver = data.teams.every((t) => t.rankCalculatedFinal > 0);
if (seasonOver) {
  const lastWeek = Math.max(...fetched.map((g) => g.week));
  for (const g of fetched.filter((g) => g.week === lastWeek && g.type !== "regular")) {
    const [f1, f2] = g._ids.map((id) => finalRank[id]);
    if (Math.abs(f1 - f2) === 1 && Math.min(f1, f2) % 2 === 1) {
      g.placementGame = Math.min(f1, f2);
      g.finish1 = f1;
      g.finish2 = f2;
    }
  }
}

// Merge: ESPN replaces whatever we had for this season, older seasons are untouched.
const games = JSON.parse(fs.readFileSync("data/games.json", "utf8"));
const before = games.filter((g) => g.season === season).length;
const merged = [...games.filter((g) => g.season !== season), ...fetched.map(({ _ids, ...g }) => g)]
  .sort((a, b) => a.season - b.season || a.week - b.week);

// Safety net: never shrink a season (e.g. if ESPN returned a partial response).
if (fetched.length < before) {
  console.error(`ESPN returned ${fetched.length} games for ${season}, but we already have ${before}. Not overwriting.`);
  process.exit(1);
}
fs.writeFileSync("data/games.json", JSON.stringify(merged, null, 1));
console.log(`${season}: ${before} → ${fetched.length} games${seasonOver ? " (season complete, finishes recorded)" : ""}`);
