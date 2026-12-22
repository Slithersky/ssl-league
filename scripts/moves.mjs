// Turns data/trades-raw.json (from fetch-trades.mjs) into the Moves page data: waiver/free-agent pickups,
// drops and trades. Runs at build time; only the results go into the page.
// Trades: every trade with what each side's new players added; no won-lost records.

const BENCH = 20, IR = 21;
const POS = { 1: "QB", 2: "RB", 3: "WR", 4: "TE", 5: "K", 16: "D/ST" };
// Lineup slot → positions that can fill it. 7 = OP (superflex), 23 = FLEX.
const SLOT_OK = { 0: [1], 2: [2], 4: [3], 6: [4], 16: [16], 17: [5], 23: [2, 3, 4], 7: [1, 2, 3, 4] };
const SLOT_ORDER = [0, 2, 4, 6, 16, 17, 23, 7]; // dedicated slots first, then FLEX, then OP: filling greedily in this order gives the best lineup
const r1 = (n) => Math.round(n * 10) / 10;
const isStarter = (slot) => slot !== BENCH && slot !== IR;

export function buildMoves(raw, games, shared = {}, manual = []) {
  const people = (t) => shared[t] ?? [t]; // a shared team ("Scott & Alex") credits each manager
  const playerSeasons = new Map(), slotsBySeason = {};
  const trades = [], tradeTotals = {}, pickups = [], drops = [];
  const seasonsUsed = [];
  for (const [sKey, d] of Object.entries(raw).sort((a, b) => a[0] - b[0])) {
    const season = Number(sKey);
    const periods = Object.keys(d.lineups ?? {}).map(Number).sort((a, b) => a - b);
    if (periods.length < 2) continue;
    // A season where every week shows the same rosters is ESPN's end-of-season snapshot, not real weekly lineups: skip it.
    const sig = (w) => JSON.stringify(Object.entries(d.lineups[w]).map(([t, e]) => [t, e.map((x) => x[0]).sort()]).sort());
    if (periods.every((w) => sig(w) === sig(periods[0]))) continue;
    seasonsUsed.push(season);
    const T = (id) => d.teams[id] ?? `Team ${id}`;
    const P = (id) => ({ name: d.players[id]?.[0] ?? `Player ${id}`, pos: POS[d.players[id]?.[1]] ?? "" });
    const sg = games.filter((g) => g.season === season);

    // Who had each player each week, and what they scored (starters only count).
    const owner = {}, line = {};
    for (const w of periods) {
      owner[w] = {}; line[w] = {};
      for (const [tid, ents] of Object.entries(d.lineups[w])) {
        line[w][tid] = ents;
        for (const [pid, slot, pts] of ents) owner[w][pid] = { team: tid, slot, pts: pts ?? 0 };
      }
    }
    // Replacement level each week, by position: the average score of the bottom third of that week's starters there.
    // (Teams rarely roster a spare kicker or defense, so "next guy on a bench" doesn't work for every position.)
    // Points above replacement (par) puts QBs, RBs, WRs, TEs, kickers and defenses on one scale.
    const repl = {};
    for (const w of periods) {
      const byPos = {};
      for (const ents of Object.values(line[w])) for (const [pid, slot, pts] of ents) if (isStarter(slot)) (byPos[d.players[pid]?.[1]] ??= []).push(pts ?? 0);
      repl[w] = {};
      for (const [pos, arr] of Object.entries(byPos)) {
        arr.sort((a, b) => a - b);
        const low = arr.slice(0, Math.max(1, Math.round(arr.length / 3)));
        repl[w][pos] = low.reduce((a, b) => a + b, 0) / low.length;
      }
    }
    const parOf = (pid, w, pts) => pts - (repl[w][d.players[pid]?.[1]] ?? 0);

    // Only starts in games that matter count: regular season and playoffs, not consolation games or weeks a team didn't play.
    // Scoring periods map to matchup weeks (some seasons had 2-week playoff rounds).
    const maxWeek = Math.max(...sg.map((g) => g.week));
    const extra = sg.some((g) => g.placementGame === 1) ? periods.at(-1) - maxWeek : 0;
    const weekOf = (p) => (extra > 0 && p > maxWeek - extra ? maxWeek - extra + Math.ceil((p - (maxWeek - extra)) / 2) : p);
    const gameType = {};
    for (const g of sg) for (const t of [g.team1, g.team2]) gameType[`${t}|${g.week}`] = g.type;
    const counts = (tid, w) => /^(regular|playoff)$/.test(gameType[`${T(tid)}|${weekOf(w)}`] ?? "");

    // Started points for a player on one team, from week `from` until he left that team.
    const stint = (pid, tid, from) => {
      let pts = 0, par = 0, starts = 0, weeks = 0, last = null;
      for (const w of periods) {
        if (w < from) continue;
        const o = owner[w][pid];
        if (!o || o.team !== tid) { if (weeks) break; else continue; }
        weeks++; last = w;
        if (isStarter(o.slot) && counts(tid, w)) { pts += o.pts; par += parOf(pid, w, o.pts); starts++; }
      }
      return { pts: r1(pts), par: r1(par), starts, weeks, until: last };
    };

    // Pickups (ADD) and drops from waiver / free-agent transactions.
    const adds = [], dropList = [];
    for (const [period, date, items] of d.moves ?? []) {
      for (const [isAdd, pid, from, to] of items) {
        if (isAdd && to > 0 && !(from > 0)) adds.push({ period, date, pid: String(pid), team: String(to) });
        if (!isAdd && from > 0) dropList.push({ period, date, pid: String(pid), team: String(from) });
      }
    }
    const addedNear = (pid, tid, a, b) => adds.some((x) => x.pid === pid && x.team === tid && x.period >= a && x.period <= b);

    // Trades: players changing teams between consecutive weeks with no pickup behind it.
    // The draft is the roster before Week 1 (period 0), so trades made after the draft but before Week 1 show up too.
    const tradePeriods = d.draft?.length ? [0, ...periods] : periods;
    if (d.draft?.length) { owner[0] = {}; for (const [pid, tid] of d.draft) owner[0][String(pid)] = { team: String(tid), slot: BENCH, pts: 0 }; }
    const legs = new Map();
    for (let i = 1; i < tradePeriods.length; i++) {
      const a = tradePeriods[i - 1], b = tradePeriods[i];
      for (const [pid, o] of Object.entries(owner[a])) {
        const nb = owner[b][pid];
        if (!nb || nb.team === o.team || addedNear(pid, nb.team, a, b)) continue;
        const key = `${a === 0 ? 0 : b}|${[o.team, nb.team].sort().join("-")}`;
        if (!legs.has(key)) legs.set(key, { week: a === 0 ? 0 : b, legs: [] }); // week 0 = preseason
        legs.get(key).legs.push({ pid, from: o.team, to: nb.team });
      }
    }
    for (const { week, legs: ls } of legs.values()) {
      const teamIds = [...new Set(ls.flatMap((l) => [l.from, l.to]))];
      if (teamIds.length !== 2) continue;
      const sides = teamIds.map((tid) => {
        const got = ls.filter((l) => l.to === tid).map((l) => ({ ...P(l.pid), ...stint(l.pid, tid, week) }));
        return { team: T(tid), got, par: r1(got.reduce((s, x) => s + x.par, 0)) };
      });
      const graded = sides.every((s) => s.got.length); // draft picks on one side: listed, not graded
      if (graded) { sides[0].net = r1(sides[0].par - sides[1].par); sides[1].net = r1(sides[1].par - sides[0].par); }
      trades.push({ season, week, sides, graded });
      for (const s of sides) {
        const r = (tradeTotals[s.team] ??= { team: s.team, n: 0, best: null });
        r.n++;
        if (graded && s.net > 0 && (!r.best || s.net > r.best.net)) r.best = { season, week, net: s.net, got: s.got.map((x) => x.name), gave: sides.find((o) => o !== s).got.map((x) => x.name) };
      }
    }

    // Player seasons: started points for each manager, regular season and playoffs only (for the Hall of Fame and all-time teams).
    for (const w of periods) for (const [tid, ents] of Object.entries(line[w])) {
      if (!counts(tid, w)) continue;
      for (const [pid, slot, pts] of ents) {
        if (!isStarter(slot)) continue;
        const k = `${season}|${tid}|${pid}`;
        const r = playerSeasons.get(k) ?? { season, team: T(tid), pid: String(pid), ...P(pid), pts: 0, starts: 0 };
        r.pts += pts ?? 0; r.starts++; playerSeasons.set(k, r);
      }
    }
    // Lineup slots that season (the most common set teams used), for building all-time lineups.
    {
      const seen = new Map();
      for (const w of periods) for (const ents of Object.values(line[w])) {
        const c = {}; for (const [, slot] of ents) if (isStarter(slot)) c[slot] = (c[slot] ?? 0) + 1;
        const k = JSON.stringify(Object.entries(c).sort()); seen.set(k, (seen.get(k) ?? 0) + 1);
      }
      slotsBySeason[season] = Object.fromEntries(JSON.parse([...seen.entries()].sort((a, b) => b[1] - a[1])[0][0]));
    }

    // Pickup value: started points for the team that grabbed him, until he left.
    const seenPick = new Set();
    for (const a of adds) {
      const firstWeek = periods.find((w) => w >= a.period && owner[w][a.pid]?.team === a.team);
      if (firstWeek == null) continue;
      const s = stint(a.pid, a.team, firstWeek);
      const key = `${a.team}|${a.pid}|${firstWeek}`; // the same pickup logged twice counts once
      if (seenPick.has(key)) continue;
      seenPick.add(key);
      if (s.starts > 0) pickups.push({ season, week: firstWeek, team: T(a.team), ...P(a.pid), ...s });
    }
    // Drop cost: what the dropped player would have added to the team that cut him. Each week after the drop
    // (regular season and playoffs, while someone else had him rostered), his score against the lowest-scoring
    // player that team actually started at a spot he could fill, as if they'd kept starting him every week (good weeks and bad).
    // Weeks he sat unclaimed on waivers can't be counted: ESPN only keeps scores for rostered players.
    const lastDrop = new Map();
    for (const x of dropList) { const k = `${x.team}|${x.pid}`; if (!lastDrop.has(k) || lastDrop.get(k).period < x.period) lastDrop.set(k, x); }
    for (const x of lastDrop.values()) {
      const pos = d.players[x.pid]?.[1];
      let cost = 0, helped = 0, seen = 0; const to = new Set();
      for (const w of periods) {
        if (w <= x.period || !counts(x.team, w)) continue;
        const o = owner[w][x.pid];
        if (!o) continue; // unrostered that week: no score on file
        if (o.team === x.team) break; // he came back: stop counting
        seen++; to.add(T(o.team));
        const mine = (line[w][x.team] ?? []).filter(([, slot]) => isStarter(slot) && (SLOT_OK[slot] ?? []).includes(pos));
        if (!mine.length) continue;
        const worst = Math.min(...mine.map(([, , pts]) => pts ?? 0));
        cost += o.pts - worst; if (o.pts > worst) helped++; // every week counts, good and bad: no hindsight benching
      }
      if (cost > 0) drops.push({ season, week: x.period, team: T(x.team), ...P(x.pid), cost: r1(cost), helped, weeks: seen, to: [...to] });
    }

  }

  const top = (arr, f, n) => arr.slice().sort((a, b) => f(b) - f(a)).slice(0, n);
  // Keep what the page shows: league-wide lists, each season's top, and each manager's top.
  const keep = (arr, f, nAll, nSeason, nTeam) => {
    const out = new Set(top(arr, f, nAll));
    for (const s of seasonsUsed) top(arr.filter((x) => x.season === s), f, nSeason).forEach((x) => out.add(x));
    for (const t of new Set(arr.map((x) => x.team))) top(arr.filter((x) => x.team === t), f, nTeam).forEach((x) => out.add(x));
    return top([...out], f, out.size);
  };
  // Hand-entered player seasons (config "manualPlayerSeasons") for years ESPN has no weekly lineups, e.g. 2017.
  // Matched to ESPN's player by name, so they join that player's career with the same manager.
  const pidByName = {};
  for (const d of Object.values(raw)) for (const [pid, [nm]] of Object.entries(d.players ?? {})) pidByName[nm] ??= pid;
  for (const m of manual ?? []) {
    const pid = pidByName[m.name] ?? `manual:${m.name}`;
    playerSeasons.set(`${m.season}|manual|${pid}`, { season: m.season, team: m.team, pid, name: m.name, pos: m.pos, pts: m.pts, starts: m.starts, manual: true });
  }

  // Hall of Fame: the best single seasons at each position (started points for one manager).
  const ps = [...playerSeasons.values()].map((r) => ({ ...r, pts: r1(r.pts) }));
  const POS_ORDER = ["QB", "RB", "WR", "TE", "D/ST", "K"];
  // Keep enough for the page's team filter: top 5 ever and top 5 for each manager.
  const hof = Object.fromEntries(POS_ORDER.map((pos) => {
    const arr = ps.filter((r) => r.pos === pos), out = new Set(top(arr, (r) => r.pts, 5));
    for (const p of new Set(arr.flatMap((r) => people(r.team)))) top(arr.filter((r) => people(r.team).includes(p)), (r) => r.pts, 5).forEach((r) => out.add(r));
    return [pos, top([...out], (r) => r.pts, out.size).map(({ pid, ...r }) => r)];
  }));

  // All-time team for each manager: career started points per player with that manager, best lineup using the latest season's slots.
  const slots = slotsBySeason[Math.max(...Object.keys(slotsBySeason).map(Number))] ?? {};
  const SLOT_NAME = { 0: "QB", 2: "RB", 4: "WR", 6: "TE", 16: "D/ST", 17: "K", 23: "FLEX", 7: "OP" };
  const POS_ID = { QB: 1, RB: 2, WR: 3, TE: 4, K: 5, "D/ST": 16 };
  const career = {};
  for (const r of ps) for (const person of people(r.team)) {
    const c = ((career[person] ??= {})[r.pid] ??= { name: r.name, pos: r.pos, pts: 0, starts: 0, seasons: [] });
    c.pts += r.pts; c.starts += r.starts; if (!c.seasons.includes(r.season)) c.seasons.push(r.season);
  }
  const allTime = {};
  for (const [person, players] of Object.entries(career)) {
    const pool = Object.values(players).sort((a, b) => b.pts - a.pts), used = new Set(), lineup = [];
    for (const slot of SLOT_ORDER) for (let n = 0; n < (slots[slot] ?? 0); n++) {
      const p = pool.find((q) => !used.has(q) && (SLOT_OK[slot] ?? []).includes(POS_ID[q.pos]));
      if (p) { used.add(p); lineup.push({ slot: SLOT_NAME[slot] ?? String(slot), ...p, pts: r1(p.pts), seasons: p.seasons.sort((a, b) => a - b) }); }
    }
    allTime[person] = lineup;
  }

  return {
    seasons: seasonsUsed,
    hof,
    allTime,
    trades: trades.sort((a, b) => b.season - a.season || b.week - a.week),
    tradeTotals: Object.values(tradeTotals),
    // Kickers and defenses get streamed and passed around every week, so they're left out of pickups and drops.
    pickups: keep(pickups.filter((x) => x.pos !== "K" && x.pos !== "D/ST"), (x) => x.par, 25, 10, 5),
    drops: keep(drops.filter((x) => x.pos !== "K" && x.pos !== "D/ST"), (x) => x.cost, 25, 10, 5),
  };
}
