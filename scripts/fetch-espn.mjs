// Pulls completed matchups from ESPN and merges them into data/games.json.
//
// Usage:
//   node scripts/fetch-espn.mjs                → update the current season
//   node scripts/fetch-espn.mjs 2026           → update a specific season
//   node scripts/fetch-espn.mjs --all          → pull every season ESPN lets us see (first run for a new league)
//   node scripts/fetch-espn.mjs 2026 --discover → print ESPN teams and their owners (for data/owners.json)
//   node scripts/fetch-espn.mjs --all --discover → same, for every season
//   node scripts/fetch-espn.mjs --all --seeds    → refresh only the playoff seeds and divisions (same as --names, which pulls both)
//   node scripts/fetch-espn.mjs --all --names    → refresh only the team names each manager used each season
//
// Private league: needs two cookies from a logged-in browser, passed as env vars
// (GitHub → repo Settings → Secrets and variables → Actions):
//   ESPN_S2  and  ESPN_SWID
import fs from "node:fs";

const cfg = JSON.parse(fs.readFileSync("league.config.json", "utf8"));
const LEAGUE_ID = process.env.ESPN_LEAGUE_ID ?? cfg.leagueId;
const args = process.argv.slice(2);
const all = args.includes("--all"); // every season we can reach, oldest first
const discover = args.includes("--discover");
const namesOnly = args.includes("--names") || args.includes("--seeds"); // refresh only team names and seeds, leave games alone
const yearArg = Number(args.find((a) => /^\d{4}$/.test(a))) || guessSeason();

function guessSeason() {
  const now = new Date();
  // NFL season year = the year it started; Jan–Feb games belong to the previous year.
  return now.getMonth() < 2 ? now.getFullYear() - 1 : now.getFullYear();
}

// Clean up pasted values: strip spaces, tabs, line breaks, quotes and any other invisible characters.
const clean = (v = "") => v.replace(/[^\x21-\x7E]/g, "").replace(/^["']+|["']+$/g, "").replace(/;$/, "");
function cookieHeader() {
  const s2 = clean(process.env.ESPN_S2);
  let swid = clean(process.env.ESPN_SWID);
  if (!s2 || !swid) throw new Error("Missing ESPN_S2 / ESPN_SWID (league is private). Re-run the two `read -rs` lines.");
  if (!swid.startsWith("{")) swid = `{${swid}}`; // braces sometimes get left off when copying
  const problems = [];
  if (!/^\{[0-9A-F-]{36}\}$/i.test(swid)) problems.push(`SWID should look like {XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX} (38 characters) — yours is ${swid.length} characters`);
  if (s2.length < 100) problems.push(`espn_s2 should be a few hundred characters long — yours is ${s2.length}. It may not have copied in full`);
  if (problems.length) throw new Error("Cookie values look wrong:\n  - " + problems.join("\n  - "));
  return `espn_s2=${s2}; SWID=${swid}`;
}

// ESPN serves 2018+ from /seasons/, and older seasons only from /leagueHistory/ (which returns an array).
async function espn(season, views) {
  const q = views.map((v) => `view=${v}`).join("&");
  const base = "https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl";
  const urls = season >= 2018
    ? [`${base}/seasons/${season}/segments/0/leagues/${LEAGUE_ID}?${q}`, `${base}/leagueHistory/${LEAGUE_ID}?seasonId=${season}&${q}`]
    : [`${base}/leagueHistory/${LEAGUE_ID}?seasonId=${season}&${q}`];
  const headers = { Cookie: cookieHeader() };
  let last;
  for (const url of urls) {
    const res = await fetch(url, { headers });
    if (res.ok) { const j = await res.json(); const d = Array.isArray(j) ? j[0] : j; if (d?.teams?.length) return d; last = new Error("no data"); }
    else last = new Error(`ESPN returned ${res.status}${res.status === 401 ? " (cookies expired, or no access to that season)" : ""}`);
  }
  throw last;
}

const owners = fs.existsSync("data/owners.json") ? JSON.parse(fs.readFileSync("data/owners.json", "utf8")) : {};
const firstName = (full) => full.split(" ")[0];

// Teams are matched to people by their ESPN owner (so people can come and go and take over teams).
// data/owners.json "byOwner": { "Full Name": "Name used on the site" }. Unmapped owners show by first name.
function namesFor(data, season) {
  const memberName = Object.fromEntries((data.members ?? []).map((m) => [m.id, `${m.firstName ?? ""} ${m.lastName ?? ""}`.trim() || m.displayName]));
  const out = {};
  for (const t of data.teams) {
    const full = (t.owners ?? []).map((o) => memberName[o] ?? o);
    const mapped = [...new Set(full.map((n) => owners.byOwner?.[n] ?? firstName(n)))]; // one person on two ESPN accounts shows once
    out[t.id] = owners.overrides?.[season]?.[t.id] ?? owners.byTeamId?.[t.id] ?? (mapped.join(" & ") || `Team ${t.id}`);
  }
  // two people with the same first name in one season: add the last initial
  const seen = {};
  for (const [id, n] of Object.entries(out)) (seen[n] ??= []).push(id);
  for (const ids of Object.values(seen)) if (ids.length > 1) for (const id of ids) {
    const t = data.teams.find((x) => String(x.id) === id);
    out[id] += ` (${t.abbrev ?? t.name ?? id})`;
  }
  return { out, memberName };
}


async function loadSeason(season) {
  const data = await espn(season, ["mTeam", "mMatchupScore", "mSettings"]);
  const { out: names, memberName } = namesFor(data, season);
  return { data, names, memberName };
}

function toGames(season, { data, names }) {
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
      team1: names[m.home.teamId],
      team2: names[m.away.teamId],
      score1: Math.round(m.home.totalPoints * 100) / 100,
      score2: Math.round(m.away.totalPoints * 100) / 100,
      _ids: [m.home.teamId, m.away.teamId],
    });
  }
  // Once the season is over, ESPN knows final places → mark the final-week placement games.
  const finalRank = Object.fromEntries(data.teams.map((t) => [t.id, t.rankCalculatedFinal]));
  const seasonOver = data.teams.every((t) => t.rankCalculatedFinal > 0);
  if (seasonOver && fetched.length) {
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
  return { fetched, seasonOver };
}

const file = "data/games.json";
let games = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : [];
const seasonsToDo = all
  ? Array.from({ length: guessSeason() - (cfg.firstSeasonGuess ?? 2012) + 1 }, (_, i) => (cfg.firstSeasonGuess ?? 2012) + i)
  : [yearArg];
const unreachable = [];
const namesFile = "data/teamnames.json";
const teamNames = fs.existsSync(namesFile) ? JSON.parse(fs.readFileSync(namesFile, "utf8")) : {};
const seedsFile = "data/seeds.json"; // ESPN's own playoff seed and division for each team, by season (division winners get the top seeds, so seeds are not just record order)
const seeds = fs.existsSync(seedsFile) ? JSON.parse(fs.readFileSync(seedsFile, "utf8")) : {};

for (const season of seasonsToDo) {
  let loaded;
  try { loaded = await loadSeason(season); }
  catch (e) {
    if (!all || /Cookie values look wrong/.test(e.message)) throw e; // a bad cookie fails every season, so say so instead of skipping
    unreachable.push(season); // seasons before you joined (or before the league existed) usually land here
    continue;
  }
  if (discover) {
    console.log(`ESPN teams for ${season}:`);
    for (const t of loaded.data.teams) {
      const own = (t.owners ?? []).map((o) => loaded.memberName[o] ?? o).join(" & ");
      console.log(`  teamId ${t.id}: "${t.name ?? `${t.location} ${t.nickname}`}" — owner: ${own}  → shows as "${loaded.names[t.id]}"`);
    }
    continue;
  }
  // Team names (the pun or reference each manager picked), kept by manager and season in data/teamnames.json.
  teamNames[season] = {};
  for (const t of loaded.data.teams) {
    const nm = (t.name ?? `${t.location ?? ""} ${t.nickname ?? ""}`).replace(/\s+/g, " ").trim();
    if (nm) teamNames[season][loaded.names[t.id]] = nm;
  }
  const divName = Object.fromEntries((loaded.data.settings?.scheduleSettings?.divisions ?? []).map((d) => [d.id, d.name]));
  const sd = {};
  for (const t of loaded.data.teams) {
    const seed = Number(t.playoffSeed) || 0;
    const div = divName[t.divisionId] ?? (divName && Object.keys(divName).length ? String(t.divisionId) : null);
    if (seed > 0 || div) sd[loaded.names[t.id]] = { ...(seed > 0 ? { seed } : {}), ...(div ? { division: div } : {}) };
  }
  if (Object.values(sd).some((x) => x.seed)) seeds[season] = sd; // keep what we had if ESPN has no seeds for this season
  const nSeeds = Object.values(seeds[season] ?? {}).filter((x) => x.seed).length;
  if (namesOnly) { console.log(`${season}: ${Object.keys(teamNames[season]).length} team names, ${nSeeds} playoff seeds`); continue; }
  const { fetched, seasonOver } = toGames(season, loaded);
  const before = games.filter((g) => g.season === season).length;
  // Safety net: never shrink a season (e.g. if ESPN returned a partial response).
  if (fetched.length < before) { console.error(`${season}: ESPN returned ${fetched.length} games but we already have ${before}. Not overwriting.`); continue; }
  games = [...games.filter((g) => g.season !== season), ...fetched.map(({ _ids, ...g }) => g)]
    .sort((a, b) => a.season - b.season || a.week - b.week);
  console.log(`${season}: ${before} → ${fetched.length} games${seasonOver ? " (season complete, finishes recorded)" : ""}`);
}

if (discover) {
  console.log(`\nPeople show by first name. To change one, add to data/owners.json → "byOwner": { "Full Name As Shown Above": "Name On The Site" }`);
} else {
  if (!namesOnly) fs.writeFileSync(file, JSON.stringify(games, null, 1));
  fs.writeFileSync(namesFile, JSON.stringify(teamNames, null, 1));
  fs.writeFileSync(seedsFile, JSON.stringify(seeds, null, 1));
}
if (unreachable.length) console.log(`\nCouldn't read: ${unreachable.join(", ")} (no access, or the league didn't exist yet). That's expected for seasons before you joined.`);
