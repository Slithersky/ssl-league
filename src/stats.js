// SSL League stats engine — every number on the site is computed from games.json.
// Pure functions, no dependencies: runs in the browser and in Node.

export const round2 = (n) => Math.round(n * 100) / 100;
const pct = (w, l, t) => (w + l + t ? (w + t / 2) / (w + l + t) : null);

// One row per team per game, from that team's point of view.
export function teamRows(games) {
  const rows = [];
  for (const g of games) {
    const res = g.score1 > g.score2 ? ["W", "L"] : g.score1 < g.score2 ? ["L", "W"] : ["T", "T"];
    rows.push({ ...g, team: g.team1, opp: g.team2, pf: g.score1, pa: g.score2, result: res[0], finish: g.finish1 });
    rows.push({ ...g, team: g.team2, opp: g.team1, pf: g.score2, pa: g.score1, result: res[1], finish: g.finish2 });
  }
  return rows;
}

export function record(rows) {
  const w = rows.filter((r) => r.result === "W").length;
  const l = rows.filter((r) => r.result === "L").length;
  const t = rows.length - w - l;
  const pf = rows.reduce((s, r) => s + r.pf, 0);
  const pa = rows.reduce((s, r) => s + r.pa, 0);
  const n = rows.length;
  return { w, l, t, pct: pct(w, l, t), pf: round2(pf), pa: round2(pa), pfAvg: n ? round2(pf / n) : null, paAvg: n ? round2(pa / n) : null, games: n };
}

export const fmtRecord = (r) => `${r.w}-${r.l}${r.t ? "-" + r.t : ""}`;

export function seasons(games) {
  return [...new Set(games.map((g) => g.season))].sort((a, b) => a - b);
}

export function teams(games) {
  return [...new Set(games.flatMap((g) => [g.team1, g.team2]))];
}

// A season is complete once its championship game is in.
export const seasonComplete = (games, season) => games.some((g) => g.season === season && g.placementGame === 1);

// Final finish for every team in a completed season: { team: place }
export function finishes(games, season) {
  const out = {};
  for (const g of games.filter((g) => g.season === season && g.placementGame)) {
    out[g.team1] = g.finish1;
    out[g.team2] = g.finish2;
  }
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
      reg: record(reg.filter((r) => r.team === team)),
      playoffs: record(po.filter((r) => r.team === team)),
      vsLeague: med[team],
      allPlay: ap[team],
      finish: fin[team] ?? null,
    }))
    .sort((a, b) => (a.finish ?? 99) - (b.finish ?? 99) || b.reg.pct - a.reg.pct || b.reg.pf - a.reg.pf);
}

// Prestige Power Rankings — same formula as the sheet:
// (1 + 0.2*titles) * ((regWins/avgRegPct)*0.1 + (playoffWins/avgPlayoffPct)*0.2) / seasons
export function prestige(games) {
  const rows = teamRows(games);
  const list = teams(games).map((team) => {
    const mine = rows.filter((r) => r.team === team);
    const reg = record(mine.filter((r) => r.type === "regular"));
    const po = record(mine.filter((r) => r.type === "playoff"));
    const yrs = [...new Set(mine.map((r) => r.season))];
    const fins = yrs.map((y) => finishes(games, y)[team]).filter(Boolean);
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
  return list.sort((a, b) => b.score - a.score).map((t, i) => ({ rank: i + 1, ...t }));
}

// Streaks: regular season + playoffs (consolation excluded), carried across seasons, like the sheet.
export function streaks(games, team) {
  const rows = teamRows(games).filter((r) => r.team === team && r.type !== "consolation");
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
export function headToHead(games, a, b) {
  const rows = teamRows(games).filter((r) => r.team === a && r.opp === b);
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
  const rows = teamRows(games).filter((r) => r.team === team);
  const yrs = [...new Set(rows.map((r) => r.season))];
  const perSeason = yrs.map((y) => {
    const s = rows.filter((r) => r.season === y);
    return {
      season: y,
      reg: record(s.filter((r) => r.type === "regular")),
      playoffs: record(s.filter((r) => r.type === "playoff")),
      madePlayoffs: s.some((r) => r.type === "playoff"),
      finish: finishes(games, y)[team] ?? null,
      sackoGame: s.some((r) => r.placementGame === 9),
      teamsInLeague: teams(games.filter((g) => g.season === y)).length,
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
    streaks: streaks(games, team),
    reg: record(rows.filter((r) => r.type === "regular")),
    playoffs: record(rows.filter((r) => r.type === "playoff")),
  };
}

// Record book: top-N lists for a game type ("regular" or "playoff").
export function recordBook(games, type, n = 10, team = null) {
  const gs = games.filter((g) => g.type === type && (!team || g.team1 === team || g.team2 === team)).map((g) => {
    const win = g.score1 >= g.score2;
    return {
      ...g,
      winner: win ? g.team1 : g.team2, loser: win ? g.team2 : g.team1,
      wScore: Math.max(g.score1, g.score2), lScore: Math.min(g.score1, g.score2),
      total: round2(g.score1 + g.score2), margin: round2(Math.abs(g.score1 - g.score2)),
    };
  });
  const rows = teamRows(games.filter((g) => g.type === type)).filter((r) => !team || r.team === team);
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
        season: y, team, complete, finish, nTeams, reg: rec, playoffs: po, scoringIndex, playoffIndex, parts,
        rating: Object.values(parts).reduce((a, b) => a + b, 0),
        allPlay: ap[team], bestWeek: { pf: best.pf, week: best.week, opp: best.opp },
      });
    }
  }
  return out.sort((a, b) => b.rating - a.rating).map((x, i) => ({ rank: i + 1, ...x }));
}

// Elo: a running power rating for every team, updated after every game (FiveThirtyEight NFL-style).
//   start 1500 · K = 20 for every game, playoffs included · margin-of-victory multiplier with diminishing returns
//   consolation games don't count · 25% reversion to 1500 between seasons
//   a new combined team (e.g. "Scott & Alex") starts at the average of its owners' ratings
export const ELO = { start: 1500, k: 20, playoffK: 20, revert: 0.25 };

export function elo(games) {
  const rating = {};
  const history = []; // { season, week, team, elo, opp, result, delta }
  const games2 = games.filter((g) => g.type !== "consolation");
  let season = null;
  const init = (t) => {
    if (rating[t] != null) return;
    const parts = t.split(" & ").filter((p) => rating[p] != null);
    rating[t] = parts.length ? parts.reduce((s, p) => s + rating[p], 0) / parts.length : ELO.start;
  };
  for (const g of games2) {
    if (g.season !== season) {
      season = g.season;
      for (const t of Object.keys(rating)) rating[t] = ELO.start + (1 - ELO.revert) * (rating[t] - ELO.start);
    }
    init(g.team1); init(g.team2);
    const r1 = rating[g.team1], r2 = rating[g.team2];
    const exp1 = 1 / (1 + 10 ** ((r2 - r1) / 400));
    const s1 = g.score1 > g.score2 ? 1 : g.score1 < g.score2 ? 0 : 0.5;
    const margin = Math.abs(g.score1 - g.score2);
    const winnerDiff = s1 === 1 ? r1 - r2 : s1 === 0 ? r2 - r1 : 0;
    const mult = s1 === 0.5 ? 1 : Math.log(margin / 10 + 1) * (2.2 / (winnerDiff * 0.001 + 2.2));
    const d = (g.type === "playoff" ? ELO.playoffK : ELO.k) * mult * (s1 - exp1);
    rating[g.team1] = r1 + d;
    rating[g.team2] = r2 - d;
    history.push({ season: g.season, week: g.week, type: g.type, team: g.team1, opp: g.team2, elo: rating[g.team1], delta: d, pf: g.score1, pa: g.score2 });
    history.push({ season: g.season, week: g.week, type: g.type, team: g.team2, opp: g.team1, elo: rating[g.team2], delta: -d, pf: g.score2, pa: g.score1 });
  }
  const lastSeason = games.at(-1)?.season;
  const active = new Set(games.filter((g) => g.season === lastSeason).flatMap((g) => [g.team1, g.team2]));
  const teamsOut = Object.keys(rating).map((t) => {
    const h = history.filter((x) => x.team === t);
    const peak = h.reduce((a, b) => (b.elo > a.elo ? b : a));
    const low = h.reduce((a, b) => (b.elo < a.elo ? b : a));
    // change over the last 4 games
    const prev = h.length > 4 ? h[h.length - 5].elo : h[0].elo - h[0].delta;
    const now = active.has(t) ? rating[t] : h.at(-1).elo; // retired teams keep the rating from their last game
    return { team: t, elo: now, active: active.has(t), peak, low, trend: active.has(t) ? now - prev : 0, games: h.length, last: h.at(-1) };
  }).sort((a, b) => b.elo - a.elo);
  const biggest = history.filter((x) => x.delta > 0).sort((a, b) => b.delta - a.delta).slice(0, 5);
  return { teams: teamsOut, history, biggest };
}

// Value over average (fantasy DVOA): each week, how far a team's score was above or below that
// week's league average, as a %. No opponent adjustment, since in fantasy nobody can defend you.
export function voaWeeks(games) {
  const rows = teamRows(games.filter((g) => g.type !== "consolation"));
  const allRows = teamRows(games); // weekly average uses every team that played that week
  const avg = {};
  for (const r of allRows) (avg[`${r.season}:${r.week}`] ??= []).push(r.pf);
  const wkAvg = Object.fromEntries(Object.entries(avg).map(([k, v]) => [k, v.reduce((a, b) => a + b, 0) / v.length]));
  return rows.map((r) => ({ season: r.season, week: r.week, type: r.type, team: r.team, opp: r.opp, pf: r.pf, result: r.result, voa: r.pf / wkAvg[`${r.season}:${r.week}`] - 1 }));
}

export function voaSeason(games, season) {
  const w = voaWeeks(games).filter((x) => x.season === season);
  const out = [...new Set(w.map((x) => x.team))].map((team) => {
    const mine = w.filter((x) => x.team === team);
    const mean = mine.reduce((s, x) => s + x.voa, 0) / mine.length;
    const sd = Math.sqrt(mine.reduce((s, x) => s + (x.voa - mean) ** 2, 0) / mine.length);
    const last4 = mine.slice(-4);
    return {
      team, voa: mean, last4: last4.reduce((s, x) => s + x.voa, 0) / last4.length, consistency: sd,
      best: mine.reduce((a, b) => (b.voa > a.voa ? b : a)), worst: mine.reduce((a, b) => (b.voa < a.voa ? b : a)),
      rec: record(teamRows(games.filter((g) => g.season === season && g.type === "regular")).filter((r) => r.team === team)),
      weeks: mine,
    };
  });
  return out.sort((a, b) => b.voa - a.voa);
}
