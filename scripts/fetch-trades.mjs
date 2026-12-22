// Pulls every trade and every week's lineups (who started, who sat, what each player scored)
// into data/trades-raw.json. The site turns that into trade grades at build time.
//
// Usage (same cookies as fetch-espn.mjs):
//   node scripts/fetch-trades.mjs          → every season (first run; takes a few minutes)
//   node scripts/fetch-trades.mjs 2026     → refresh one season (weekly, during the season)
import fs from "node:fs";

const cfg = JSON.parse(fs.readFileSync("league.config.json", "utf8"));
const LEAGUE_ID = process.env.ESPN_LEAGUE_ID ?? cfg.leagueId;
const BASE = "https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl";
const games = JSON.parse(fs.readFileSync("data/games.json", "utf8"));
const owners = fs.existsSync("data/owners.json") ? JSON.parse(fs.readFileSync("data/owners.json", "utf8")) : {};
const yearArg = Number(process.argv.slice(2).find((a) => /^\d{4}$/.test(a)));
const seasons = yearArg ? [yearArg] : [...new Set(games.map((g) => g.season))].sort((a, b) => a - b);
const OUT = "data/trades-raw.json";
const raw = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : {};

const clean = (v = "") => v.replace(/[^\x21-\x7E]/g, "").replace(/^["']+|["']+$/g, "").replace(/;$/, "");
function cookie() {
  const s2 = clean(process.env.ESPN_S2);
  let swid = clean(process.env.ESPN_SWID);
  if (!s2 || !swid) throw new Error("Missing ESPN_S2 / ESPN_SWID. Run the two `read -rs` lines and the export first.");
  if (!swid.startsWith("{")) swid = `{${swid}}`;
  return `espn_s2=${s2}; SWID=${swid}`;
}
const headers = { Cookie: cookie() };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(season, query) {
  const urls = season >= 2018
    ? [`${BASE}/seasons/${season}/segments/0/leagues/${LEAGUE_ID}?${query}`, `${BASE}/leagueHistory/${LEAGUE_ID}?seasonId=${season}&${query}`]
    : [`${BASE}/leagueHistory/${LEAGUE_ID}?seasonId=${season}&${query}`];
  let last = "no response";
  for (const url of urls) {
    for (let attempt = 0; attempt < 3; attempt++) {
      await sleep(120 + attempt * 800); // be polite to ESPN, back off on retries
      try {
        const res = await fetch(url, { headers });
        if (res.status === 401) throw new Error("ESPN returned 401: cookies expired or wrong. Grab fresh ones and re-run the read lines.");
        if (!res.ok) { last = `ESPN returned ${res.status}`; break; }
        const j = await res.json();
        const d = Array.isArray(j) ? j[0] : j;
        if (d) return d;
      } catch (e) { if (/401/.test(e.message)) throw e; last = e.message; }
    }
  }
  throw new Error(last);
}

// Same team → person mapping as fetch-espn.mjs, so trades use the names on the site.
const firstName = (full) => full.split(" ")[0];
function namesFor(data, season) {
  const memberName = Object.fromEntries((data.members ?? []).map((m) => [m.id, `${m.firstName ?? ""} ${m.lastName ?? ""}`.trim() || m.displayName]));
  const out = {};
  for (const t of data.teams ?? []) {
    const full = (t.owners ?? []).map((o) => memberName[o] ?? o);
    const mapped = [...new Set(full.map((n) => owners.byOwner?.[n] ?? firstName(n)))];
    out[t.id] = owners.overrides?.[season]?.[t.id] ?? owners.byTeamId?.[t.id] ?? (mapped.join(" & ") || `Team ${t.id}`);
  }
  const seen = {};
  for (const [id, n] of Object.entries(out)) (seen[n] ??= []).push(id);
  for (const ids of Object.values(seen)) if (ids.length > 1) for (const id of ids) {
    const t = data.teams.find((x) => String(x.id) === id);
    out[id] += ` (${t.abbrev ?? t.name ?? id})`;
  }
  return out;
}

const TRADE_TYPES = /^TRADE_/;
for (const season of seasons) {
  process.stdout.write(`${season}: `);
  try {
    const base = await get(season, "view=mTeam&view=mSettings&view=mStatus");
    const teams = namesFor(base, season);
    const lastWeek = Math.max(...games.filter((g) => g.season === season).map((g) => g.week));
    const periods = base.status?.latestScoringPeriod && base.status.latestScoringPeriod < (base.status.finalScoringPeriod ?? 99)
      ? base.status.latestScoringPeriod
      : base.status?.finalScoringPeriod ?? lastWeek;
    const weeks = Array.from({ length: Math.max(periods, lastWeek) }, (_, i) => i + 1);

    // Trades: every trade-related transaction, week by week (proposals carry the players, accepts and upholds say it went through).
    // Waiver and free-agent pickups (and drops) too, so a player changing teams can be told apart from a drop-and-pickup.
    const tx = new Map(), moves = new Map();
    for (const wk of [0, ...weeks]) {
      const d = await get(season, `view=mTransactions2&scoringPeriodId=${wk}`);
      for (const t of d?.transactions ?? []) {
        if (/^(WAIVER|FREEAGENT|ROSTER)$/.test(t.type ?? "") && t.status === "EXECUTED" && !moves.has(t.id)) {
          const items = (t.items ?? []).filter((i) => i.type === "ADD" || i.type === "DROP");
          if (items.length) moves.set(t.id, [t.scoringPeriodId, t.processDate ?? t.proposedDate, items.map((i) => [i.type === "ADD" ? 1 : 0, i.playerId, i.fromTeamId, i.toTeamId])]);
        }
        if (!TRADE_TYPES.test(t.type ?? "") || tx.has(t.id)) continue;
        tx.set(t.id, {
          id: t.id, type: t.type, status: t.status, teamId: t.teamId, scoringPeriodId: t.scoringPeriodId,
          proposedDate: t.proposedDate, processDate: t.processDate, relatedTransactionId: t.relatedTransactionId ?? null,
          items: (t.items ?? []).map((i) => ({ playerId: i.playerId, type: i.type, fromTeamId: i.fromTeamId, toTeamId: i.toTeamId })),
        });
      }
    }

    // Draft: who drafted whom (the starting rosters), so trades made before Week 1 can be found too.
    const draftData = await get(season, "view=mDraftDetail&view=mRoster");
    const draft = (draftData?.draftDetail?.picks ?? []).filter((p) => p.playerId > 0).map((p) => [p.playerId, p.teamId, p.overallPickNumber ?? null, p.keeper ? 1 : 0]);

    // Lineups: each week, each team's players with lineup slot and points.
    const players = {}, lineups = {};
    for (const wk of weeks) {
      const d = await get(season, `view=mBoxscore&view=mMatchupScore&view=mRoster&scoringPeriodId=${wk}`);
      const byTeam = {};
      const add = (teamId, entries) => {
        if (!entries?.length || byTeam[teamId]) return;
        byTeam[teamId] = entries.map((e) => {
          const pl = e.playerPoolEntry?.player;
          if (pl) players[e.playerId] = [pl.fullName, pl.defaultPositionId];
          const pts = e.playerPoolEntry?.appliedStatTotal ?? e.appliedStatTotal ?? null;
          return [e.playerId, e.lineupSlotId, pts == null ? null : Math.round(pts * 100) / 100];
        });
      };
      for (const m of d?.schedule ?? []) for (const side of [m.home, m.away]) if (side) add(side.teamId, side.rosterForCurrentScoringPeriod?.entries);
      for (const t of d?.teams ?? []) add(t.id, t.roster?.entries); // fallback when the box score has no roster
      if (Object.keys(byTeam).length) lineups[wk] = byTeam;
    }

    raw[season] = { teams, trades: [...tx.values()], moves: [...moves.values()], draft, players, lineups };
    const accepted = [...tx.values()].filter((t) => t.type === "TRADE_ACCEPT").length;
    console.log(`${accepted} accepted trades, ${tx.size} trade records, ${moves.size} pickups/drops, ${draft.length} draft picks, ${Object.keys(lineups).length} weeks of lineups, ${Object.keys(players).length} players`);
  } catch (e) {
    console.log(`skipped (${e.message})`);
    if (/401/.test(e.message)) break;
  }
}

fs.writeFileSync(OUT, JSON.stringify(raw));
console.log(`\nSaved ${OUT} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB). Tell Claude it's done.`);
