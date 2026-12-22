// League stats engine — every number on the site is computed from games.json.
// Pure functions, no dependencies: runs in the browser and in Node.

export const round2 = (n) => Math.round(n * 100) / 100;
const pct = (w, l, t) => (w + l + t ? (w + t / 2) / (w + l + t) : null);

// One row per team per game, from that team's point of view.
// The two rows for each game are built once and reused: games never change after load, and nothing edits a row.
const ROWS = new WeakMap();
function rowsOf(g) {
  let pair = ROWS.get(g);
  if (!pair) {
    // g.ruledWinner: a league ruling can decide a game differently from the scoreboard
    const res = g.ruledWinner ? (g.ruledWinner === g.team1 ? ["W", "L"] : ["L", "W"]) : g.score1 > g.score2 ? ["W", "L"] : g.score1 < g.score2 ? ["L", "W"] : ["T", "T"];
    pair = [
      { ...g, team: g.team1, opp: g.team2, pf: g.score1, pa: g.score2, result: res[0], finish: g.finish1 },
      { ...g, team: g.team2, opp: g.team1, pf: g.score2, pa: g.score1, result: res[1], finish: g.finish2 },
    ];
    ROWS.set(g, pair);
  }
  return pair;
}
export function teamRows(games) {
  const rows = [];
  for (const g of games) { const [a, b] = rowsOf(g); rows.push(a, b); }
  return rows;
}

// Per-season lookups on the same games list are cached (the site always passes the same full list).
const memo = (fn) => { const c = new WeakMap(); return (games, key) => { let m = c.get(games); if (!m) c.set(games, (m = new Map())); if (!m.has(key)) m.set(key, fn(games, key)); return m.get(key); }; };

export function record(rows) {
  const w = rows.filter((r) => r.result === "W").length;
  const l = rows.filter((r) => r.result === "L").length;
  const t = rows.length - w - l;
  const pf = rows.reduce((s, r) => s + r.pf, 0);
  const pa = rows.reduce((s, r) => s + r.pa, 0);
  const n = rows.length;
  return { w, l, t, pct: pct(w, l, t), pf: round2(pf), pa: round2(pa), pfAvg: n ? round2(pf / n) : null, paAvg: n ? round2(pa / n) : null, games: n };
}

// Some leagues add a weekly "vs. median" game (beat the league median = a win) to every team's record from a given season.
let MEDIAN_SINCE = null;
export function setMedianGame(since) { MEDIAN_SINCE = since ?? null; }
export const medianCounts = (season) => MEDIAN_SINCE != null && season >= MEDIAN_SINCE;
// A team's official record for a season: head-to-head plus the median game where the league uses one.
export function officialRecord(h2h, med, season) {
  if (!medianCounts(season) || !med) return h2h;
  const w = h2h.w + med.w, l = h2h.l + med.l, t = h2h.t, g = w + l + t;
  return { ...h2h, w, l, t, games: g, pct: g ? (w + 0.5 * t) / g : 0 };
}
export const fmtRecord = (r) => `${r.w}-${r.l}${r.t ? "-" + r.t : ""}`;

export function seasons(games) {
  return [...new Set(games.map((g) => g.season))].sort((a, b) => a - b);
}

export function teams(games) {
  return [...new Set(games.flatMap((g) => [g.team1, g.team2]))];
}

// Shared teams: two people running one team, e.g. { "Scott & Alex": ["Scott", "Alex"] }.
// Season tables keep the shared team as one team. Career views (team pages, Prestige, head-to-head,
// record-book and ranking filters) credit each person with its games.
let SHARED = {};
export function setShared(map) { SHARED = map ?? {}; }
const personsOf = (t) => SHARED[t] ?? [t];
export const isPerson = (team, person) => team === person || personsOf(team).includes(person);
// Format helpers: leagues change size over time, so nothing assumes 10 teams or a 6-team playoff.
export const nTeamsIn = memo((games, season) => teams(games.filter((g) => g.season === season)).length);
export const isSackoGame = (games, g) => !!g.placementGame && g.placementGame === nTeamsIn(games, g.season) - 1;
// Playoff field size for a season; a season with no playoff games yet uses the latest season that has them.
export function playoffSize(games, season) {
  for (let y = season; y >= Math.min(...games.map((g) => g.season)); y--) {
    const n = new Set(games.filter((g) => g.season === y && g.type === "playoff").flatMap((g) => [g.team1, g.team2])).size;
    if (n) return n;
  }
  return 6;
}
export function people(games) { return [...new Set(teams(games).flatMap(personsOf))]; }
const expandSelf = (rows) => rows.flatMap((r) => personsOf(r.team).map((p) => (p === r.team ? r : { ...r, team: p, asTeam: r.team })));
const expandBoth = (rows) => expandSelf(rows).flatMap((r) => personsOf(r.opp).map((o) => (o === r.opp ? r : { ...r, opp: o })));
function personFinishes(games, season) {
  const f = finishes(games, season), out = { ...f };
  for (const [t, place] of Object.entries(f)) for (const p of personsOf(t)) if (!(p in f)) out[p] = place;
  return out;
}

// A season is complete once its championship game is in.
export const seasonComplete = (games, season) => games.some((g) => g.season === season && g.placementGame === 1);

// Final finish for every team in a completed season: { team: place }
export const finishes = memo(finishesOf);
function finishesOf(games, season) {
  const out = {};
  for (const g of games.filter((g) => g.season === season && g.placementGame)) {
    out[g.team1] = g.finish1;
    out[g.team2] = g.finish2;
  }
  // A season with an odd number of teams leaves one team out of the placement games: it finished last.
  const all = [...new Set(games.filter((g) => g.season === season).flatMap((g) => [g.team1, g.team2]))];
  const missing = all.filter((t) => !(t in out));
  if (Object.keys(out).length && missing.length === 1) out[missing[0]] = all.length;
  return out;
}

// "vs. league": each week, beat the league median → a win (top half of scores = W).
export function medianRecord(rows) {
  const byWeek = {};
  for (const r of rows) (byWeek[`${r.season}:${r.week}`] ??= []).push(r);
  const out = {};
  for (const wk of Object.values(byWeek)) {
    const sorted = wk.map((r) => r.pf).sort((a, b) => b - a);
    const half = sorted.length / 2;
    for (const r of wk) {
      const rank = sorted.indexOf(r.pf); // 0 = top score
      const o = (out[r.team] ??= { w: 0, l: 0 });
      rank < half ? o.w++ : o.l++;
    }
  }
  return out;
}

// All-play: every week, your score vs every other team's score.
export function allPlayRecord(rows) {
  const byWeek = {};
  for (const r of rows) (byWeek[`${r.season}:${r.week}`] ??= []).push(r);
  const out = {};
  for (const wk of Object.values(byWeek)) {
    for (const r of wk) {
      const o = (out[r.team] ??= { w: 0, l: 0, t: 0 });
      for (const x of wk) {
        if (x === r) continue;
        r.pf > x.pf ? o.w++ : r.pf < x.pf ? o.l++ : o.t++;
      }
    }
  }
  return out;
}

export function seasonStandings(games, season) {
  const rows = teamRows(games.filter((g) => g.season === season));
  const reg = rows.filter((r) => r.type === "regular");
  const po = rows.filter((r) => r.type === "playoff");
  const med = medianRecord(reg);
  const ap = allPlayRecord(reg);
  const fin = finishes(games, season);
  return teams(games.filter((g) => g.season === season))
    .map((team) => ({
      team,
      ...(() => { const rec = record(reg.filter((r) => r.team === team)); return { reg: rec, official: officialRecord(rec, med[team], season) }; })(),
      playoffs: record(po.filter((r) => r.team === team)),
      vsLeague: med[team],
      allPlay: ap[team],
      finish: fin[team] ?? null,
    }))
    .sort((a, b) => (a.finish ?? 99) - (b.finish ?? 99) || b.official.pct - a.official.pct || b.reg.pf - a.reg.pf);
}

// Prestige Power Rankings — same formula as the sheet:
// (1 + 0.2*titles) * ((regWins/avgRegPct)*0.1 + (playoffWins/avgPlayoffPct)*0.2) / seasons
export function prestige(games, minSeasons = 0) {
  const rows = expandSelf(teamRows(games));
  const list = people(games).map((team) => {
    const mine = rows.filter((r) => r.team === team);
    const reg = record(mine.filter((r) => r.type === "regular"));
    const po = record(mine.filter((r) => r.type === "playoff"));
    const yrs = [...new Set(mine.map((r) => r.season))];
    const fins = yrs.map((y) => personFinishes(games, y)[team]).filter(Boolean);
    const titles = fins.filter((f) => f === 1).length;
    return {
      team, titles, reg, playoffs: po, seasons: yrs.length, seasonList: yrs,
      avgFinish: fins.length ? fins.reduce((a, b) => a + b, 0) / fins.length : null,
    };
  });
  const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const avgReg = avg(list.map((t) => t.reg.pct ?? 0));
  const avgPo = avg(list.map((t) => t.playoffs.pct ?? 0));
  for (const t of list) {
    const regTerm = ((t.reg.w + t.reg.t / 2) / avgReg) * 0.1;
    const poTerm = ((t.playoffs.w + t.playoffs.t / 2) / avgPo) * 0.2;
    t.score = ((1 + 0.2 * t.titles) * (regTerm + poTerm)) / t.seasons;
  }
  // Managers with fewer than minSeasons seasons are listed below the ranked ones, unranked.
  const byScore = (a, b) => b.score - a.score;
  const ranked = list.filter((t) => t.seasons >= minSeasons).sort(byScore).map((t, i) => ({ rank: i + 1, ...t }));
  return [...ranked, ...list.filter((t) => t.seasons < minSeasons).sort(byScore).map((t) => ({ rank: null, ...t }))];
}

// Streaks: regular season + playoffs (consolation excluded), carried across seasons, like the sheet.
export function streaks(games, team, asPerson = false) {
  const rows = (asPerson ? expandSelf(teamRows(games).filter((r) => isPerson(r.team, team))) : teamRows(games)).filter((r) => r.team === team && r.type !== "consolation");
  const best = { W: { len: 0, runs: [] }, L: { len: 0, runs: [] } };
  let cur = null;
  const close = () => {
    if (!cur || cur.result === "T") return;
    const b = best[cur.result];
    if (cur.len > b.len) { b.len = cur.len; b.runs = [cur]; }
    else if (cur.len === b.len) b.runs.push(cur);
  };
  for (const r of rows) {
    if (cur && cur.result === r.result) { cur.len++; cur.end = r; }
    else { close(); cur = { result: r.result, len: 1, start: r, end: r }; }
  }
  const current = cur ? { result: cur.result, len: cur.len } : null;
  close();
  return { longestWin: best.W, longestLoss: best.L, current };
}

// Current streak for everyone (for the home page / recap).
export function currentStreaks(games) {
  return teams(games).map((t) => ({ team: t, ...streaks(games, t).current }));
}

// Head-to-head between two teams.
export function headToHead(games, a, b, asPerson = false) {
  const rows = (asPerson ? expandBoth(teamRows(games).filter((r) => isPerson(r.team, a) && isPerson(r.opp, b))) : teamRows(games)).filter((r) => r.team === a && r.opp === b); // narrow to the two sides before expanding shared teams
  const bySeason = seasons(games)
    .map((y) => ({
      season: y,
      reg: record(rows.filter((r) => r.season === y && r.type === "regular")),
      playoffs: record(rows.filter((r) => r.season === y && r.type === "playoff")),
    }))
    .filter((s) => s.reg.games || s.playoffs.games);
  return {
    reg: record(rows.filter((r) => r.type === "regular")),
    playoffs: record(rows.filter((r) => r.type === "playoff")),
    bySeason,
    games: rows.slice().reverse(),
  };
}

// Team profile (the Team Inquiry tab).
export function teamProfile(games, team) {
  const rows = expandSelf(teamRows(games).filter((r) => isPerson(r.team, team))).filter((r) => r.team === team);
  const yrs = [...new Set(rows.map((r) => r.season))];
  const perSeason = yrs.map((y) => {
    const s = rows.filter((r) => r.season === y);
    const regRec = record(s.filter((r) => r.type === "regular"));
    const med = medianCounts(y) ? medianRecord(teamRows(games.filter((g) => g.season === y && g.type === "regular")))[s.find((r) => r.asTeam)?.asTeam ?? team] : null;
    return {
      season: y,
      reg: regRec,
      official: officialRecord(regRec, med, y),
      playoffs: record(s.filter((r) => r.type === "playoff")),
      madePlayoffs: s.some((r) => r.type === "playoff"),
      finish: personFinishes(games, y)[team] ?? null,
      asTeam: s.find((r) => r.asTeam)?.asTeam ?? null,
      sackoGame: s.some((r) => r.placementGame && r.placementGame === nTeamsIn(games, y) - 1),
      teamsInLeague: nTeamsIn(games, y),
    };
  });
  const done = perSeason.filter((s) => s.finish);
  const regSeasons = perSeason.filter((s) => s.reg.games);
  const by = (f, dir) => regSeasons.slice().sort((a, b) => dir * (f(a) - f(b)))[0];
  const all = rows.filter((r) => r.type === "regular" || r.type === "playoff");
  const hi = all.slice().sort((a, b) => b.pf - a.pf)[0];
  const lo = all.slice().sort((a, b) => a.pf - b.pf)[0];
  return {
    team,
    perSeason,
    regOfficial: perSeason.reduce((t, s) => { const o = s.official; const w = t.w + o.w, l = t.l + o.l, ti = t.t + o.t, g = w + l + ti; return { w, l, t: ti, games: g, pct: g ? (w + 0.5 * ti) / g : 0 }; }, { w: 0, l: 0, t: 0, games: 0, pct: 0 }), // head-to-head plus the median game, over every season
    seasons: yrs,
    bestFinish: done.length ? Math.min(...done.map((s) => s.finish)) : null,
    worstFinish: done.length ? Math.max(...done.map((s) => s.finish)) : null,
    playoffSeasons: perSeason.filter((s) => s.madePlayoffs).map((s) => s.season),
    finalsSeasons: perSeason.filter((s) => s.finish === 1 || s.finish === 2).map((s) => s.season),
    titleSeasons: perSeason.filter((s) => s.finish === 1).map((s) => s.season),
    sackoGameSeasons: perSeason.filter((s) => s.sackoGame).map((s) => s.season),
    sackoSeasons: perSeason.filter((s) => s.finish && s.finish === s.teamsInLeague).map((s) => s.season),
    bestRecord: by((s) => s.reg.pct, -1),
    worstRecord: by((s) => s.reg.pct, 1),
    highGame: hi,
    lowGame: lo,
    streaks: streaks(games, team, true),
    coManaged: perSeason.filter((s) => s.asTeam).map((s) => ({ season: s.season, team: s.asTeam })),
    reg: record(rows.filter((r) => r.type === "regular")),
    playoffs: record(rows.filter((r) => r.type === "playoff")),
  };
}

// Record book: top-N lists for a game type ("regular" or "playoff").
export function recordBook(games, type, n = 10, team = null) {
  const gs = games.filter((g) => g.type === type && (!team || isPerson(g.team1, team) || isPerson(g.team2, team))).map((g) => {
    const win = g.ruledWinner ? g.ruledWinner === g.team1 : g.score1 >= g.score2;
    return {
      ...g,
      winner: win ? g.team1 : g.team2, loser: win ? g.team2 : g.team1,
      wScore: Math.max(g.score1, g.score2), lScore: Math.min(g.score1, g.score2),
      total: round2(g.score1 + g.score2), margin: round2(Math.abs(g.score1 - g.score2)),
    };
  });
  const rows = teamRows(games.filter((g) => g.type === type)).filter((r) => !team || isPerson(r.team, team));
  const top = (arr, f, dir = -1) => arr.slice().sort((a, b) => dir * (f(a) - f(b))).slice(0, n);
  const decisive = gs.filter((g) => g.margin > 0);
  return {
    mostPoints: top(rows, (r) => r.pf),
    fewestPoints: top(rows, (r) => r.pf, 1),
    highestTotal: top(gs, (g) => g.total),
    lowestTotal: top(gs, (g) => g.total, 1),
    biggestMargin: top(decisive, (g) => g.margin),
    smallestMargin: top(decisive, (g) => g.margin, 1),
    fewestInWin: top(rows.filter((r) => r.result === "W"), (r) => r.pf, 1),
    mostInLoss: top(rows.filter((r) => r.result === "L"), (r) => r.pf),
  };
}

// Luck: actual wins vs. expected wins from all-play (your weekly score vs. every other team).
// expected = all-play win% × games. luck = actual − expected (+ = schedule helped you).
// season = a year, or null for all-time (sums each season's numbers).
export function luck(games, season = null) {
  const yrs = season ? [season] : seasons(games);
  const out = {};
  for (const y of yrs) {
    const rows = teamRows(games.filter((g) => g.season === y && g.type === "regular"));
    if (!rows.length) continue;
    const ap = allPlayRecord(rows);
    const leaguePF = rows.reduce((s, r) => s + r.pf, 0) / rows.length;
    for (const t of new Set(rows.map((r) => r.team))) {
      const mine = rows.filter((r) => r.team === t);
      const rec = record(mine);
      const a = ap[t];
      const apPct = (a.w + a.t / 2) / (a.w + a.l + a.t);
      const o = (out[t] ??= { team: t, w: 0, l: 0, t: 0, games: 0, apW: 0, apL: 0, apT: 0, expected: 0, pf: 0, pa: 0, leaguePF: 0, seasons: 0 });
      o.w += rec.w; o.l += rec.l; o.t += rec.t; o.games += rec.games;
      o.apW += a.w; o.apL += a.l; o.apT += a.t;
      o.expected += apPct * rec.games;
      o.pf += rec.pf; o.pa += rec.pa; o.leaguePF += leaguePF * rec.games; o.seasons++;
    }
  }
  return Object.values(out).map((o) => ({
    ...o,
    actual: o.w + o.t / 2,
    luck: o.w + o.t / 2 - o.expected,
    apPct: (o.apW + o.apT / 2) / (o.apW + o.apL + o.apT),
    pfAvg: o.pf / o.games,
    paAvg: o.pa / o.games,
    paVsLeague: o.pa / o.games - o.leaguePF / o.games, // + = opponents scored more than league average against you
  })).sort((a, b) => b.luck - a.luck);
}

// Luckiest / unluckiest single seasons ever.
export function luckiestSeasons(games) {
  return seasons(games).flatMap((y) => luck(games, y).map((t) => ({ ...t, season: y })))
    .filter((t) => t.games >= 10).sort((a, b) => b.luck - a.luck);
}

// Hall of Fame: great single seasons ("Jeremy's 2022 team"), not careers. Not every year has one.
//   finish: 35 for a title, 10 for runner-up, 3 for any other playoff trip
//   + 100 × (regular-season win% − .500)      → 12-2 (.857) is +35.7
//   + 200 × (scoring index − 1)               → scoring 10% above that season's league average is +20
//   + 100 × (playoff scoring index − 1)       → playoff points per game vs. everyone's scores those same weeks
//     (half the weight of regular-season scoring, since it's only 2–3 games)
// The Hall holds the 5 best seasons ever; a new great season has to knock one out.
export const HOF = { champion: 35, runnerUp: 10, playoffs: 3, winPct: 100, scoring: 200, playoffScoring: 100, size: 5, honorable: 3 };

export function seasonScores(games) {
  const out = [];
  for (const y of seasons(games)) {
    const yg = games.filter((g) => g.season === y);
    const rows = teamRows(yg);
    const reg = rows.filter((r) => r.type === "regular");
    if (!reg.length) continue;
    const leaguePPG = reg.reduce((s, r) => s + r.pf, 0) / reg.length;
    const ap = allPlayRecord(reg);
    const medY = medianCounts(y) ? medianRecord(reg) : null;
    const fin = finishes(games, y);
    const complete = seasonComplete(games, y);
    for (const team of new Set(reg.map((r) => r.team))) {
      const mine = rows.filter((r) => r.team === team);
      const rec = record(mine.filter((r) => r.type === "regular"));
      const po = record(mine.filter((r) => r.type === "playoff"));
      const madePlayoffs = po.games > 0;
      const finish = fin[team] ?? null;
      const scoringIndex = rec.pfAvg / leaguePPG;
      const finishPts = finish === 1 ? HOF.champion : finish === 2 ? HOF.runnerUp : madePlayoffs ? HOF.playoffs : 0;
      // playoff scoring vs. everyone's scores in those same weeks (consolation games included),
      // so a league-wide high-scoring week doesn't make every playoff team look great
      const poWeeks = new Set(mine.filter((r) => r.type === "playoff").map((r) => r.week));
      const sameWeeks = rows.filter((r) => poWeeks.has(r.week) && r.type !== "regular");
      const weekAvg = sameWeeks.length ? sameWeeks.reduce((s, r) => s + r.pf, 0) / sameWeeks.length : null;
      const playoffIndex = po.games ? po.pfAvg / weekAvg : null;
      const parts = {
        finish: finishPts,
        record: HOF.winPct * (rec.pct - 0.5),
        scoring: HOF.scoring * (scoringIndex - 1),
        playoffScoring: playoffIndex ? HOF.playoffScoring * (playoffIndex - 1) : 0,
      };
      const score = Object.values(parts).reduce((a, b) => a + b, 0);
      const best = mine.slice().sort((a, b) => b.pf - a.pf)[0];
      const a = ap[team];
      out.push({
        season: y, team, complete, finish, reg: rec, playoffs: po, scoringIndex, playoffIndex, leaguePPG, parts, score,
        allPlay: a, bestWeek: { pf: best.pf, week: best.week, opp: best.opp },
        // in-progress seasons: what a title / runner-up finish would bring
        // playoff scoring isn't known yet, so project it at the team's regular-season pace
        ifChampion: score - parts.finish - parts.playoffScoring + HOF.champion + HOF.playoffScoring * ((playoffIndex ?? scoringIndex) - 1),
        ifRunnerUp: score - parts.finish - parts.playoffScoring + HOF.runnerUp + HOF.playoffScoring * ((playoffIndex ?? scoringIndex) - 1),
      });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

export function hallOfFame(games) {
  const all = seasonScores(games);
  const done = all.filter((x) => x.complete); // already sorted best first
  const inducted = done.slice(0, HOF.size);
  const cutoff = inducted.at(-1)?.score ?? 0;
  return {
    inducted,
    cutoff,
    honorable: done.slice(HOF.size, HOF.size + HOF.honorable),
    watch: all.filter((x) => !x.complete && x.ifChampion > cutoff).sort((a, b) => b.ifChampion - a.ifChampion),
  };
}

// Hall of Shame: the 5 worst single seasons ever, driven mostly by the regular season.
//   finish: 15 for last place (the Sacko), 5 for the 9th-place game
//   + 100 × (.500 − regular-season win%)
//   + 200 × (1 − scoring index)
export const HOS = { last: 15, secondLast: 5, winPct: 100, scoring: 200, size: 5, dishonorable: 3 };

export function seasonShame(games) {
  const out = [];
  for (const y of seasons(games)) {
    const rows = teamRows(games.filter((g) => g.season === y));
    const reg = rows.filter((r) => r.type === "regular");
    if (!reg.length) continue;
    const leaguePPG = reg.reduce((s, r) => s + r.pf, 0) / reg.length;
    const nTeams = new Set(reg.map((r) => r.team)).size;
    const fin = finishes(games, y);
    const complete = seasonComplete(games, y);
    for (const team of new Set(reg.map((r) => r.team))) {
      const mine = rows.filter((r) => r.team === team);
      const rec = record(mine.filter((r) => r.type === "regular"));
      const cons = record(mine.filter((r) => r.type === "consolation"));
      const madePlayoffs = mine.some((r) => r.type === "playoff");
      const finish = fin[team] ?? null;
      const scoringIndex = rec.pfAvg / leaguePPG;
      const cWeeks = new Set(mine.filter((r) => r.type === "consolation").map((r) => r.week));
      const same = rows.filter((r) => cWeeks.has(r.week) && r.type !== "regular");
      const consIndex = cons.games ? cons.pfAvg / (same.reduce((s, r) => s + r.pf, 0) / same.length) : null;
      const finishPts = finish === nTeams ? HOS.last : finish === nTeams - 1 ? HOS.secondLast : 0;
      const parts = {
        finish: finishPts,
        record: HOS.winPct * (0.5 - rec.pct),
        scoring: HOS.scoring * (1 - scoringIndex),
      };
      const score = Object.values(parts).reduce((a, b) => a + b, 0);
      const worst = mine.slice().sort((a, b) => a.pf - b.pf)[0];
      const base = score - parts.finish;
      out.push({
        season: y, team, complete, finish, nTeams, reg: rec, consolation: cons, scoringIndex, consIndex, parts, score,
        allPlay: allPlayRecord(reg)[team], worstWeek: { pf: worst.pf, week: worst.week, opp: worst.opp },
        // in-progress: what finishing last would bring
        ifLast: base + HOS.last,
      });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

export function hallOfShame(games) {
  const all = seasonShame(games);
  const done = all.filter((x) => x.complete);
  const inducted = done.slice(0, HOS.size);
  const cutoff = inducted.at(-1)?.score ?? 0;
  return {
    inducted, cutoff,
    dishonorable: done.slice(HOS.size, HOS.size + HOS.dishonorable),
    // current season: only teams that would actually make the Hall of Shame by finishing last
    watch: all.filter((x) => !x.complete && x.ifLast > cutoff).sort((a, b) => b.ifLast - a.ifLast),
  };
}

// All-time season rankings: every team-season ever on one scale.
// Weighted so regular-season scoring matters most and playoff scoring least
// (roughly: scoring 40%, record 28%, finish 24%, playoff scoring 8% of the spread).
//   finish: +28 title, +3 runner-up, +3 other playoff trip, −5 9th place, −17 last place (Sacko)
//   + 90  × (regular-season win% − .500)
//   + 260 × (regular-season scoring index − 1)
//   + 40  × (playoff scoring index − 1)   → vs. everyone's scores in those same weeks
export const RATING = { champion: 28, runnerUp: 3, playoffs: 3, secondLast: -5, last: -17, winPct: 90, scoring: 260, playoffScoring: 40 };

export function seasonRatings(games) {
  const out = [];
  for (const y of seasons(games)) {
    const rows = teamRows(games.filter((g) => g.season === y));
    const reg = rows.filter((r) => r.type === "regular");
    if (!reg.length) continue;
    const leaguePPG = reg.reduce((s, r) => s + r.pf, 0) / reg.length;
    const ap = allPlayRecord(reg);
    const medY = medianCounts(y) ? medianRecord(reg) : null;
    const fin = finishes(games, y);
    const nTeams = new Set(reg.map((r) => r.team)).size;
    const complete = seasonComplete(games, y);
    for (const team of new Set(reg.map((r) => r.team))) {
      const mine = rows.filter((r) => r.team === team);
      const rec = record(mine.filter((r) => r.type === "regular"));
      const po = record(mine.filter((r) => r.type === "playoff"));
      const finish = fin[team] ?? null;
      const scoringIndex = rec.pfAvg / leaguePPG;
      const poWeeks = new Set(mine.filter((r) => r.type === "playoff").map((r) => r.week));
      const same = rows.filter((r) => poWeeks.has(r.week) && r.type !== "regular");
      const playoffIndex = po.games ? po.pfAvg / (same.reduce((s, r) => s + r.pf, 0) / same.length) : null;
      const finishPts = finish === 1 ? RATING.champion : finish === 2 ? RATING.runnerUp : po.games ? RATING.playoffs
        : finish === nTeams ? RATING.last : finish === nTeams - 1 ? RATING.secondLast : 0;
      const parts = {
        finish: finishPts,
        record: RATING.winPct * (rec.pct - 0.5),
        scoring: RATING.scoring * (scoringIndex - 1),
        playoffScoring: playoffIndex ? RATING.playoffScoring * (playoffIndex - 1) : 0,
      };
      const best = mine.slice().sort((a, b) => b.pf - a.pf)[0];
      out.push({
        season: y, team, complete, finish, nTeams, reg: rec, official: officialRecord(rec, medY?.[team], y), playoffs: po, scoringIndex, playoffIndex, parts,
        rating: Object.values(parts).reduce((a, b) => a + b, 0),
        allPlay: ap[team], bestWeek: { pf: best.pf, week: best.week, opp: best.opp },
      });
    }
  }
  return out.sort((a, b) => b.rating - a.rating).map((x, i) => ({ rank: i + 1, ...x }));
}

// Value over average (fantasy DVOA): each week, how far a team's score was above or below that
// week's league average, as a %. No opponent adjustment, since in fantasy nobody can defend you.
export const voaWeeks = memo(voaWeeksOf);
function voaWeeksOf(games) {
  const rows = teamRows(games.filter((g) => g.type !== "consolation"));
  const allRows = teamRows(games); // weekly average uses every team that played that week
  const avg = {};
  for (const r of allRows) (avg[`${r.season}:${r.week}`] ??= []).push(r.pf);
  const wkAvg = Object.fromEntries(Object.entries(avg).map(([k, v]) => [k, v.reduce((a, b) => a + b, 0) / v.length]));
  return rows.map((r) => ({ season: r.season, week: r.week, type: r.type, team: r.team, opp: r.opp, pf: r.pf, result: r.result, voa: r.pf / wkAvg[`${r.season}:${r.week}`] - 1 }));
}

// Cached per season: the VOA page needs every season at once for its best/worst lists.
export const voaSeason = memo(voaSeasonOf);
function voaSeasonOf(games, season) {
  const w = voaWeeks(games).filter((x) => x.season === season);
  const reg = teamRows(games.filter((g) => g.season === season && g.type === "regular"));
  const med = medianCounts(season) ? medianRecord(reg) : {};
  const out = [...new Set(w.map((x) => x.team))].map((team) => {
    const mine = w.filter((x) => x.team === team);
    const mean = mine.reduce((s, x) => s + x.voa, 0) / mine.length;
    const sd = Math.sqrt(mine.reduce((s, x) => s + (x.voa - mean) ** 2, 0) / mine.length);
    const last4 = mine.slice(-4);
    return {
      team, voa: mean, last4: last4.reduce((s, x) => s + x.voa, 0) / last4.length, consistency: sd,
      best: mine.reduce((a, b) => (b.voa > a.voa ? b : a)), worst: mine.reduce((a, b) => (b.voa < a.voa ? b : a)),
      rec: officialRecord(record(reg.filter((r) => r.team === team)), med[team], season), // head-to-head plus the median game where the league has one
      weeks: mine,
    };
  });
  return out.sort((a, b) => b.voa - a.voa);
}


// ---------- Weekly winners: the team with the league-high score each week (money weeks) ----------
// scope "regular" counts regular-season weeks only. A week counts once every game in it is final.
export function weeklyWinners(games, scope = "regular") {
  const weeks = new Map();
  for (const g of games) {
    if (scope === "regular" && g.type !== "regular") continue;
    const k = `${g.season}-${g.week}`;
    if (!weeks.has(k)) weeks.set(k, { season: g.season, week: g.week, rows: [] });
    const w = weeks.get(k);
    w.rows.push({ team: g.team1, score: g.score1 }, { team: g.team2, score: g.score2 });
  }
  const full = {}; // most teams seen in any week of that season = a complete week
  for (const w of weeks.values()) full[w.season] = Math.max(full[w.season] ?? 0, w.rows.length);
  const out = [];
  for (const w of [...weeks.values()].sort((a, b) => a.season - b.season || a.week - b.week)) {
    if (w.rows.length < full[w.season]) continue;
    const rows = w.rows.slice().sort((a, b) => b.score - a.score);
    const top = rows.filter((r) => r.score === rows[0].score);
    const second = rows.find((r) => r.score < rows[0].score);
    for (const t of top)
      out.push({ season: w.season, week: w.week, team: t.team, score: t.score, share: 1 / top.length,
        margin: second ? round2(t.score - second.score) : 0, runnerUp: second?.team ?? null });
  }
  return out;
}

export function weeklyWinnerTable(games, scope = "regular") {
  const wins = weeklyWinners(games, scope);
  const rows = Object.fromEntries(teams(games).map((t) => [t, { team: t, wins: 0, bySeason: {}, weeksPlayed: 0, best: null }]));
  const played = {};
  for (const g of games) if (scope !== "regular" || g.type === "regular") for (const t of [g.team1, g.team2]) played[t] = (played[t] ?? 0) + 1;
  const complete = new Set(wins.map((w) => `${w.season}-${w.week}`));
  for (const w of wins) {
    const r = rows[w.team];
    r.wins += w.share;
    r.bySeason[w.season] = (r.bySeason[w.season] ?? 0) + w.share;
    if (!r.best || w.score > r.best.score) r.best = w;
  }
  for (const g of games) if ((scope !== "regular" || g.type === "regular") && complete.has(`${g.season}-${g.week}`)) {
    for (const t of [g.team1, g.team2]) rows[t].weeksPlayed++;
  }
  const list = Object.values(rows).map((r) => {
    const seasons = Object.entries(r.bySeason).map(([s, n]) => ({ season: Number(s), n })).sort((a, b) => b.n - a.n || b.season - a.season);
    return { ...r, pct: r.weeksPlayed ? r.wins / r.weeksPlayed : 0, bestSeason: seasons[0] ?? null };
  }).sort((a, b) => b.wins - a.wins || b.pct - a.pct);
  list.forEach((r, i) => { r.rank = i > 0 && list[i - 1].wins === r.wins ? list[i - 1].rank : i + 1; });
  return { list, wins };
}


// Career VOA: every week a person ever played, against that week's league average. Shared teams credit both people.
export function voaCareer(games, minSeasons = 0) {
  const w = voaWeeks(games).flatMap((x) => personsOf(x.team).map((p) => ({ ...x, person: p })));
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const out = [...new Set(w.map((x) => x.person))].map((team) => {
    const mine = w.filter((x) => x.person === team);
    const m = mean(mine.map((x) => x.voa));
    const by = [...new Set(mine.map((x) => x.season))].map((season) => ({ season, voa: mean(mine.filter((x) => x.season === season).map((x) => x.voa)), weeks: mine.filter((x) => x.season === season).length }));
    return {
      team, voa: m, weeks: mine.length, seasons: by.length,
      sd: Math.sqrt(mean(mine.map((x) => (x.voa - m) ** 2))),
      best: by.reduce((a, b) => (b.voa > a.voa ? b : a)), worst: by.reduce((a, b) => (b.voa < a.voa ? b : a)),
      latest: by.at(-1), bySeason: by,
    };
  });
  // Managers with fewer than minSeasons seasons are listed below the ranked ones, unranked.
  const byVoa = (a, b) => b.voa - a.voa;
  const ranked = out.filter((x) => x.seasons >= minSeasons).sort(byVoa).map((x, i) => ({ rank: i + 1, ...x }));
  return [...ranked, ...out.filter((x) => x.seasons < minSeasons).sort(byVoa).map((x) => ({ rank: null, ...x }))];
}

// Streaks across the games given (regular season and playoffs together, in order, running over season breaks), one entry per streak.
export function streakBook(games, kind = "W", n = 10, team = null, playoffOnly = false) {
  const rows = teamRows(games.filter((g) => g.type === "playoff" || (!playoffOnly && g.type === "regular"))).filter((r) => !team || isPerson(r.team, team));
  const by = new Map();
  for (const r of rows) { const k = team ?? r.team; if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
  const out = [];
  for (const [t, list] of by) {
    list.sort((a, b) => a.season - b.season || a.week - b.week);
    let run = [];
    const flush = (last) => { if (run.length) out.push({ team: t, len: run.length, from: run[0], to: run[run.length - 1], live: last }); run = []; };
    list.forEach((r, i) => { if (r.result === kind) run.push(r); else flush(false); if (i === list.length - 1) flush(true); });
  }
  return out.sort((a, b) => b.len - a.len || b.to.season - a.to.season || b.to.week - a.to.week).slice(0, n);
}

// Whole-season marks from finished seasons (those with playoff games), by official record where a median game applies.
export function seasonBook(games, n = 10, team = null) {
  const seasons = [...new Set(games.map((g) => g.season))].filter((y) => games.some((g) => g.season === y && g.type === "playoff"));
  const rows = [];
  for (const y of seasons) for (const s of seasonStandings(games, y)) if (!team || isPerson(s.team, team)) rows.push({ team: s.team, season: y, rec: s.official, pf: s.reg.pf, pfAvg: s.reg.pfAvg });
  const top = (arr, f, dir = -1) => arr.slice().sort((a, b) => dir * (f(a) - f(b)) || b.pf - a.pf).slice(0, n);
  return {
    bestRecord: top(rows, (r) => r.rec.pct),
    worstRecord: top(rows, (r) => r.rec.pct, 1),
    mostSeasonPoints: top(rows, (r) => r.pf),
    fewestSeasonPoints: top(rows, (r) => r.pf, 1),
  };
}

// Teams that skip the first playoff round: field size minus the teams that actually play in the opening playoff week.
export function playoffByes(games, season) {
  const po = games.filter((g) => g.season === season && g.type === "playoff");
  if (!po.length) return null;
  const first = Math.min(...po.map((g) => g.week));
  const size = new Set(po.flatMap((g) => [g.team1, g.team2])).size;
  return Math.max(0, size - 2 * po.filter((g) => g.week === first).length);
}

// Rivalry notes for one person against each opponent (regular season and playoffs together).
export function rivalNotes(games, person, opponents, minGames = 4, h2h = null) {
  const per = opponents.map((opp) => {
    const rows = (h2h?.get(opp) ?? headToHead(games, person, opp, true)).games.filter((r) => r.type === "regular" || r.type === "playoff").sort((a, b) => a.season - b.season || a.week - b.week);
    if (!rows.length) return null;
    const rec = record(rows);
    const run = (kind) => { let best = { len: 0 }, cur = []; for (const r of rows) { if (r.result === kind) { cur.push(r); if (cur.length > best.len) best = { len: cur.length, from: cur[0], to: r }; } else cur = []; } return best; };
    return { opp, w: rec.w, l: rec.l, t: rec.t, games: rec.games, pct: rec.pct, playoffs: rows.filter((r) => r.type === "playoff").length, win: run("W"), loss: run("L") };
  }).filter(Boolean);
  const eligible = per.filter((x) => x.games >= minGames);
  const top = (arr, f) => arr.slice().sort((a, b) => f(b) - f(a))[0] ?? null;
  const rivalPool = per.filter((x) => x.playoffs > 0).length ? per.filter((x) => x.playoffs > 0) : eligible; // playoff meetings make a rivalry; closeness breaks ties
  return {
    rival: top(rivalPool, (x) => x.playoffs * 1000 + x.games * 10 - Math.abs(x.pct - 0.5) * 100),
    nemesis: top(eligible.filter((x) => x.pct < 0.5), (x) => -x.pct * 1000 + x.games),
    victim: top(eligible.filter((x) => x.pct > 0.5), (x) => x.pct * 1000 + x.games),
    longestWin: top(per.filter((x) => x.win.len > 1), (x) => x.win.len),
    longestLoss: top(per.filter((x) => x.loss.len > 1), (x) => x.loss.len),
  };
}

// Longest streaks of one team beating (or losing to) the same opponent, game after game, across seasons.
export function pairStreakBook(games, kind = "W", n = 10, team = null, playoffOnly = false) {
  const rows = teamRows(games.filter((g) => g.type === "playoff" || (!playoffOnly && g.type === "regular"))).filter((r) => !team || isPerson(r.team, team));
  const by = new Map();
  for (const r of rows) { const k = `${team ?? r.team}|${r.opp}`; if (!by.has(k)) by.set(k, { team: team ?? r.team, opp: r.opp, list: [] }); by.get(k).list.push(r); }
  const out = [];
  for (const { team: t, opp, list } of by.values()) {
    list.sort((a, b) => a.season - b.season || a.week - b.week);
    let run = [];
    const flush = (last) => { if (run.length > 1) out.push({ team: t, opp, len: run.length, from: run[0], to: run[run.length - 1], live: last }); run = []; };
    list.forEach((r, i) => { if (r.result === kind) run.push(r); else flush(false); if (i === list.length - 1) flush(true); });
  }
  return out.sort((a, b) => b.len - a.len || b.to.season - a.to.season || b.to.week - a.to.week).slice(0, n);
}
