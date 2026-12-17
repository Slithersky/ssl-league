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
export function recordBook(games, type, n = 10) {
  const gs = games.filter((g) => g.type === type).map((g) => {
    const win = g.score1 >= g.score2;
    return {
      ...g,
      winner: win ? g.team1 : g.team2, loser: win ? g.team2 : g.team1,
      wScore: Math.max(g.score1, g.score2), lScore: Math.min(g.score1, g.score2),
      total: round2(g.score1 + g.score2), margin: round2(Math.abs(g.score1 - g.score2)),
    };
  });
  const rows = teamRows(games.filter((g) => g.type === type));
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
