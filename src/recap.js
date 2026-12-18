// Weekly recap: finds the storylines in a week, then writes them up.
// weekFacts() is the data; writeRecap() is the built-in (no-AI) writer.
import { teamRows, record, fmtRecord, recordBook, headToHead, round2, nTeamsIn, playoffSize, medianRecord, officialRecord, setMedianGame } from "./stats.js";

const SHORT = globalThis.LEAGUE?.config?.short ?? "league";
setMedianGame(globalThis.LEAGUE?.config?.medianGame?.since);
const SK = globalThis.LEAGUE?.config?.sacko?.bare ?? "Sacko"; // what this league calls its last-place award
const before = (games, season, week) => games.filter((g) => g.season < season || (g.season === season && g.week < week));
const through = (games, season, week) => games.filter((g) => g.season < season || (g.season === season && g.week <= week));

function streakAt(rows) {
  // rows: one team's rows in order (no consolation) → current streak
  let len = 0, res = null;
  for (let i = rows.length - 1; i >= 0; i--) {
    if (res === null) res = rows[i].result;
    if (rows[i].result !== res) break;
    len++;
  }
  return { result: res, len };
}

export function latestWeek(games) {
  const last = games.at(-1);
  return { season: last.season, week: last.week };
}

export function weekFacts(games, season, week) {
  const wk = games.filter((g) => g.season === season && g.week === week);
  if (!wk.length) return null;
  const prior = before(games, season, week);
  const after = through(games, season, week);
  const seasonPrior = teamRows(prior.filter((g) => g.season === season && g.type === "regular"));
  const priorMed = medianRecord(seasonPrior);
  const priorRec = (t) => officialRecord(record(seasonPrior.filter((r) => r.team === t)), priorMed[t], season);

  const scores = wk.flatMap((g) => [g.score1, g.score2]).sort((a, b) => a - b);
  const median = (scores[Math.floor((scores.length - 1) / 2)] + scores[Math.ceil((scores.length - 1) / 2)]) / 2;

  const matchups = wk.map((g) => {
    const t1Won = g.ruledWinner ? g.ruledWinner === g.team1 : g.score1 >= g.score2;
    const [w, l, ws, ls] = t1Won ? [g.team1, g.team2, g.score1, g.score2] : [g.team2, g.team1, g.score2, g.score1];
    const margin = round2(ws - ls);
    const wPre = priorRec(w), lPre = priorRec(l);
    const tags = [];
    if (g.type === "regular" && wPre.games >= 3 && lPre.pct - wPre.pct >= 0.25) tags.push("upset");
    if (margin < 5) tags.push("nail-biter");
    if (ls > median && ls > ws * 0.9) tags.push("unlucky-loser");
    if (ws < median) tags.push("lucky-winner");
    const h2h = headToHead(after, w, l);
    const series = record([...h2h.games]); // all-time incl. playoffs
    // series streak: consecutive wins by w over l
    let seriesStreak = 0;
    for (const r of h2h.games) { if (r.result === "W") seriesStreak++; else break; }
    return {
      type: g.type, placementGame: g.placementGame ?? null, isSacko: !!g.placementGame && g.placementGame === nTeamsIn(games, season) - 1,
      winner: w, loser: l, winnerScore: ws, loserScore: ls, margin, tags,
      winnerRecordBefore: fmtRecord(wPre), loserRecordBefore: fmtRecord(lPre),
      allTimeSeries: series.w > series.l ? `${w} leads ${fmtRecord(series)}` : series.w < series.l ? `${w} trails ${fmtRecord(series)}` : `series tied ${fmtRecord(series)}`,
      seriesWinStreak: seriesStreak,
    };
  });

  const byMargin = matchups.slice().sort((a, b) => b.margin - a.margin);
  const rowsWk = teamRows(wk);
  const top = rowsWk.slice().sort((a, b) => b.pf - a.pf)[0];
  const bottom = rowsWk.slice().sort((a, b) => a.pf - b.pf)[0];

  // Streaks: extended (≥3) and snapped (was ≥3)
  const streakNews = [];
  const allRowsAfter = teamRows(after).filter((r) => r.type !== "consolation");
  const allRowsBefore = teamRows(prior).filter((r) => r.type !== "consolation");
  for (const r of rowsWk) {
    if (r.type === "consolation") continue;
    const now = streakAt(allRowsAfter.filter((x) => x.team === r.team));
    const was = streakAt(allRowsBefore.filter((x) => x.team === r.team));
    if (now.len >= 3) streakNews.push({ team: r.team, kind: now.result === "W" ? "winning" : "losing", length: now.len, status: "extended" });
    else if (was.len >= 3 && was.result !== r.result) streakNews.push({ team: r.team, kind: was.result === "W" ? "winning" : "losing", length: was.len, status: "snapped" });
  }

  // Record book: anything from this week that landed in the all-time top 10.
  const book = recordBook(after, wk[0].type === "regular" ? "regular" : "playoff", 10);
  const isThisWeek = (x) => x.season === season && x.week === week;
  const labels = {
    mostPoints: "most points in a game", fewestPoints: "fewest points in a game", highestTotal: "highest combined score",
    lowestTotal: "lowest combined score", biggestMargin: "biggest blowout", smallestMargin: "closest game",
    fewestInWin: "fewest points in a win", mostInLoss: "most points in a loss",
  };
  const recordsSet = [];
  for (const [k, list] of Object.entries(book)) {
    const valueKey = { highestTotal: "total", lowestTotal: "total", biggestMargin: "margin", smallestMargin: "margin" }[k] ?? "pf";
    const suffix = wk[0].type === "regular" ? "" : " in the playoffs";
    list.forEach((x, i) => { if (isThisWeek(x)) recordsSet.push({ list: labels[k] + suffix, rank: i + 1, team: x.team ?? x.winner, value: x[valueKey] }); });
  }

  // Personal bests: a team's highest (or lowest) score ever, and the league's season high.
  const personal = [];
  const allPrior = teamRows(prior).filter((r) => r.type !== "consolation");
  const seasonPriorAll = allPrior.filter((r) => r.season === season);
  const seasonHigh = Math.max(0, ...seasonPriorAll.map((r) => r.pf));
  for (const r of rowsWk.filter((r) => r.type !== "consolation")) {
    const mine = allPrior.filter((x) => x.team === r.team);
    if (mine.length >= 10 && r.pf > Math.max(...mine.map((x) => x.pf))) personal.push({ team: r.team, kind: "career-high", value: r.pf, previous: Math.max(...mine.map((x) => x.pf)) });
    else if (mine.length >= 10 && r.pf < Math.min(...mine.map((x) => x.pf))) personal.push({ team: r.team, kind: "career-low", value: r.pf, previous: Math.min(...mine.map((x) => x.pf)) });
    else if (seasonPriorAll.length && r.pf > seasonHigh && r.pf === top.pf) personal.push({ team: r.team, kind: "season-high", value: r.pf, previous: seasonHigh });
  }

  // Standings after this week
  const seasonRows = teamRows(after.filter((g) => g.season === season && g.type === "regular"));
  const seasonMed = medianRecord(seasonRows);
  const standings = [...new Set(seasonRows.map((r) => r.team))]
    .map((t) => ({ team: t, ...officialRecord(record(seasonRows.filter((r) => r.team === t)), seasonMed[t], season), pf: record(seasonRows.filter((r) => r.team === t)).pf }))
    .sort((a, b) => b.pct - a.pct || b.pf - a.pf)
    .map((s, i) => ({ rank: i + 1, team: s.team, record: fmtRecord(s), pf: s.pf }));

  // Per-team context for the writer: season so far, scoring rank, current streak.
  const seasonAfter = teamRows(after.filter((g) => g.season === season && g.type === "regular"));
  const teamNames = [...new Set(seasonAfter.map((r) => r.team))];
  const ppg = teamNames.map((t) => ({ t, v: record(seasonAfter.filter((r) => r.team === t)).pfAvg })).sort((a, b) => b.v - a.v);
  const teamsContext = Object.fromEntries(teamNames.map((t) => {
    const rec = record(seasonAfter.filter((r) => r.team === t));
    const st = streakAt(allRowsAfter.filter((x) => x.team === t));
    return [t, { seasonRecord: fmtRecord(rec), pointsPerGame: rec.pfAvg, scoringRank: ppg.findIndex((x) => x.t === t) + 1, currentStreak: st.len ? `${st.result}${st.len}` : null }];
  }));
  for (const m of matchups) {
    const earlier = prior.filter((g) => g.season === season && [g.team1, g.team2].includes(m.winner) && [g.team1, g.team2].includes(m.loser)).at(-1);
    if (earlier) {
      const ew = earlier.ruledWinner ? earlier.ruledWinner : earlier.score1 >= earlier.score2 ? earlier.team1 : earlier.team2;
      m.earlierWinner = ew;
      m.earlierWeek = earlier.week;
      m.earlierMeetingThisSeason = `Week ${earlier.week}: ${ew} won ${Math.max(earlier.score1, earlier.score2).toFixed(2)}–${Math.min(earlier.score1, earlier.score2).toFixed(2)}`;
    }
    if (m.placementGame) m.stakes = m.placementGame === 1 ? "CHAMPIONSHIP" : m.isSacko ? `${SK.toUpperCase()} (last-place) game` : `${m.placementGame}th-place game`.replace("3th", "3rd");
    else if (m.type === "playoff") m.stakes = "playoff elimination game";
  }

  // Length of the regular season: this season's if it's finished, otherwise last season's.
  const regOf = (y) => Math.max(0, ...games.filter((g) => g.season === y && g.type === "regular").map((g) => g.week));
  const seasonHasPlayoffs = games.some((g) => g.season === season && g.type !== "regular");
  const regWeeks = seasonHasPlayoffs ? regOf(season) : regOf(season - 1) || null;

  return {
    season, week, playoffN: playoffSize(games, season), type: wk[0].type, medianScore: round2(median), teams: teamsContext,
    matchups,
    gameOfTheWeek: matchups.slice().sort((a, b) => a.margin - b.margin)[0],
    blowout: byMargin[0],
    topScore: { team: top.team, score: top.pf },
    lowScore: { team: bottom.team, score: bottom.pf },
    streaks: streakNews,
    recordsSet,
    personalBests: personal,
    standings: wk[0].type === "regular" ? standings : null,
    regularSeasonWeeks: regWeeks || null,
    finalRegularWeek: wk[0].type === "regular" && week === regWeeks,
  };
}

// ---------- Built-in writer (no AI) ----------
// Ranks each game's storyline, then writes it up from a large pool of phrasings.
// Choices are random but seeded by season + week, so a given week always reads the same.

function rng(seedStr) {
  let h = 1779033703 ^ seedStr.length;
  for (const c of seedStr) h = Math.imul(h ^ c.charCodeAt(0), 3432918353), (h = (h << 13) | (h >>> 19));
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

const n2 = (x) => Number(x).toFixed(2);
const aN = (str) => (/^(8|11|18)(\.|\d{0,1}\.|$)/.test(String(str)) || /^8/.test(String(str)) ? "an" : "a"); // "an 11.84", "an 8.20", "an 80.10"
const ordinal = (n) => n + ({ 1: "st", 2: "nd", 3: "rd" }[n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? "th");
const wins = (rec) => Number(String(rec).split("-")[0]);

export function writeRecap(f) {
  const rand = rng(`${f.season}-${f.week}`);
  const used = new Set();
  // pick one template from a list, never reusing a template within this recap
  const pick = (list) => {
    // templates are compared by their text, since the lists are rebuilt on every call
    const fresh = list.filter((t) => !used.has(String(t)));
    const pool = fresh.length ? fresh : list;
    const t = pool[Math.floor(rand() * pool.length)];
    used.add(String(t));
    return t();
  };
  const chance = (p) => rand() < p;
  const mentioned = new Set(); // facts already used, so the notes section doesn't repeat them

  // ----- score each matchup's storyline -----
  const recBy = (team) => f.recordsSet.filter((r) => r.team === team && r.rank <= 10);
  const scored = f.matchups.map((m) => {
    let score = 0;
    const why = [];
    if (m.placementGame === 1) { score += 200; why.push("title"); }
    else if (m.isSacko) { score += 70; why.push("sacko"); }
    else if (m.type === "playoff") { score += 40; why.push("elim"); }
    if (m.tags.includes("upset")) { score += 50; why.push("upset"); }
    if (recBy(m.winner).length || recBy(m.loser).length) { score += 45; why.push("record"); }
    if (m.margin < 2) score += 35; else if (m.margin < 5) score += 22;
    if (m.margin >= 45) score += 25; else if (m.margin >= 35) score += 15;
    if (m.earlierWinner && m.earlierWinner === m.loser) { score += 14; why.push("revenge"); }
    if (m.seriesWinStreak >= 4) { score += 12; why.push("series"); }
    if (m.winnerScore === f.topScore.score) score += 10;
    if (m.loserScore === f.lowScore.score) score += 6;
    if (m.tags.includes("unlucky-loser")) score += 8;
    const ls = f.teams?.[m.loser]?.currentStreak, wsr = f.teams?.[m.winner]?.currentStreak;
    if (ls && /^L\d/.test(ls) && Number(ls.slice(1)) >= 4) score += 8;
    if (wsr && /^W\d/.test(wsr) && Number(wsr.slice(1)) >= 4) score += 8;
    score += rand() * 6; // tiebreak so the lead isn't always the same kind of game
    return { m, score, why };
  }).sort((a, b) => b.score - a.score);

  // ----- the game itself -----
  function gameLine(m) {
    const W = m.winner, L = m.loser, ws = n2(m.winnerScore), ls = n2(m.loserScore), mg = n2(m.margin);
    const wr = m.winnerRecordBefore, lr = m.loserRecordBefore;
    if (m.placementGame === 1) return pick([
      () => `${W} is the ${f.season} ${SHORT} champion. The title game against ${L} finished ${ws}–${ls}.`,
      () => `Put ${W}'s name on the banner. ${W} beat ${L} ${ws}–${ls} for the ${f.season} championship.`,
      () => `The ${f.season} title belongs to ${W}, who beat ${L} ${ws}–${ls} when it mattered most.`,
    ]);
    if (m.isSacko) return pick([
      () => `In the game nobody wanted to be in, ${L} lost the ${SK} matchup to ${W}, ${ls}–${ws}. ${L} finishes last.`,
      () => `${W} avoided the ${SK} by beating ${L} ${ws}–${ls}, which means the ${SK} is ${L}'s to keep.`,
      () => `The ${SK} goes to ${L}. ${W} won the battle for ${ordinal(m.placementGame)}, ${ws}–${ls}.`,
    ]);
    if (m.placementGame) {
      const place = ordinal(m.placementGame);
      return pick([
        () => `${W} took ${place} place by beating ${L}, ${ws}–${ls}.`,
        () => `In the ${place}-place game, ${W} beat ${L} ${ws}–${ls}.`,
        () => `${L} settles for ${ordinal(m.placementGame + 1)} after losing to ${W}, ${ls}–${ws}.`,
        () => `${W} finishes ${place}, ${ws}–${ls} over ${L}.`,
      ]);
    }
    if (m.type === "playoff") return pick([
      () => `${W} advanced by beating ${L}, ${ws}–${ls}, and ${L}'s season is over.`,
      () => `${L} is out. ${W} won ${ws}–${ls} and moves on.`,
      () => `${W} survived and advanced, ${ws}–${ls} over ${L}.`,
      () => `Win or go home, and ${L} goes home: ${W} won ${ws}–${ls}.`,
    ]);
    if (m.type === "consolation") return pick([
      () => `In the consolation bracket, ${W} beat ${L} ${ws}–${ls}.`,
      () => `${W} won a game that didn't matter much, ${ws}–${ls} over ${L}.`,
      () => `Consolation action: ${W} ${ws}, ${L} ${ls}.`,
      () => `${W} picked up a consolation win against ${L}, ${ws}–${ls}.`,
    ]);
    if (m.tags.includes("upset")) return pick([
      () => `${W} came in at ${wr} and beat ${L} (${lr}) anyway, ${ws}–${ls}.`,
      () => `On paper, ${L} (${lr}) should have handled ${W} (${wr}). The paper was wrong. ${W} won ${ws}–${ls}.`,
      () => `${W} entered the week at ${wr} and left with a win over the ${lr} ${L}, ${ws}–${ls}.`,
      () => `Nobody had ${W} (${wr}) over ${L} (${lr}). ${W} won it ${ws}–${ls}.`,
      () => `The upset of the week: ${W} (${wr}) beat ${L} (${lr}) ${ws}–${ls}.`,
    ]);
    if (m.margin < 5) return pick([
      () => `${W} escaped ${L} by ${mg}, ${ws}–${ls}.`,
      () => `${W} held off ${L} ${ws}–${ls}. ${mg} points separated them.`,
      () => `${L} lost to ${W} by ${mg} (${ls}–${ws}), the kind of loss you replay all week.`,
      () => `One different lineup decision and this one flips. ${W} beat ${L} ${ws}–${ls}.`,
      () => `${W} ${ws}, ${L} ${ls}. That's ${aN(mg)} ${mg}-point margin, about as close as it gets.`,
    ]);
    if (m.margin >= 35) return pick([
      () => `${W} beat ${L} by ${mg}, ${ws}–${ls}, and it was never close.`,
      () => `${W} hung ${ws} on ${L}, who managed ${ls}. That's ${aN(mg)} ${mg}-point beating.`,
      () => `This one was over early. ${W} ${ws}, ${L} ${ls}.`,
      () => `${L} had no answer for ${W} and lost by ${mg}, ${ls}–${ws}.`,
      () => `${W} put ${L} away ${ws}–${ls}. Margin: ${mg}.`,
    ]);
    return pick([
      () => `${W} handled ${L}, ${ws}–${ls}.`,
      () => `${W} took care of business against ${L}, ${ws}–${ls}.`,
      () => `${W} beat ${L} ${ws}–${ls}.`,
      () => `${L} fell to ${W}, ${ls}–${ws}.`,
      () => `${W} got past ${L} ${ws}–${ls}, ${aN(mg)} ${mg}-point win.`,
      () => `${W} over ${L}, ${ws}–${ls}.`,
      () => `${W} beat ${L} by ${mg}, ${ws}–${ls}.`,
    ]);
  }

  function recordLine(r, inNotes = false) {
    if (r.rank === 1) return pick([
      () => `${r.team}'s ${n2(r.value)} is a new league record for ${r.list}.`,
      () => `New league record for ${r.list}: ${n2(r.value)}, courtesy of ${r.team}.`,
      () => `${r.team} set the all-time mark for ${r.list} at ${n2(r.value)}.`,
    ]);
    if (inNotes) return pick([
      () => `${r.team}'s ${n2(r.value)} also ranks ${ordinal(r.rank)} all-time for ${r.list}.`,
      () => `Add ${r.team}'s ${n2(r.value)} to the record book too: No. ${r.rank} for ${r.list}.`,
      () => `${ordinal(r.rank).charAt(0).toUpperCase() + ordinal(r.rank).slice(1)} all-time for ${r.list}: ${r.team}, ${n2(r.value)}.`,
      () => `${r.team} also cracked the all-time top 10 for ${r.list} (${n2(r.value)}, No. ${r.rank}).`,
    ]);
    return pick([
      () => `${r.team}'s ${n2(r.value)} ranks ${ordinal(r.rank)} all-time for ${r.list}.`,
      () => `That ${n2(r.value)} goes in the record book at No. ${r.rank} for ${r.list}.`,
      () => `Only ${r.rank - 1 === 1 ? "one game has" : `${r.rank - 1} games have`} ever topped it for ${r.list} (${n2(r.value)}).`,
    ]);
  }

  function personalLine(p) {
    mentioned.add(`pb:${p.team}`);
    if (p.kind === "career-high") return pick([
      () => `That ${n2(p.value)} is the best score of ${p.team}'s ${SHORT} career, topping ${n2(p.previous)}.`,
      () => `${p.team} has never scored more than this ${n2(p.value)} (previous best: ${n2(p.previous)}).`,
      () => `Career high for ${p.team}: ${n2(p.value)}, up from ${n2(p.previous)}.`,
    ]);
    if (p.kind === "career-low") return pick([
      () => `${p.team}'s ${n2(p.value)} is a new career low, under the old mark of ${n2(p.previous)}.`,
      () => `${p.team} has never scored less than this ${n2(p.value)}.`,
    ]);
    return pick([
      () => `${p.team}'s ${n2(p.value)} is the high score of the season so far.`,
      () => `Nobody has scored more in a game this season than ${p.team}'s ${n2(p.value)}.`,
    ]);
  }

  // ----- context sentences, most interesting first -----
  function context(m, max) {
    const W = m.winner, L = m.loser, out = [];
    const T = f.teams ?? {};
    const options = [];
    const recs = [...recBy(W), ...recBy(L)].sort((a, b) => a.rank - b.rank);
    if (recs.length) {
      const r = recs[0]; // the best one goes here; the rest go in the notes
      options.push(() => recordLine(r));
      mentioned.add(`rec:${r.team}:${r.list}`);
    }
    for (const p of (f.personalBests ?? []).filter((p) => (p.team === W || p.team === L) && !mentioned.has(`pb:${p.team}`)).slice(0, 1))
      options.push(() => personalLine(p));
    if (m.earlierWinner === L && !mentioned.has(`revenge:${W}`)) options.push(() => pick([
      () => `${W} lost the first meeting in Week ${m.earlierWeek}. Not this time.`,
      () => `That avenges a Week ${m.earlierWeek} loss to ${L}.`,
      () => `${L} won their Week ${m.earlierWeek} matchup, so ${W} evened the season series.`,
    ]));
    else if (m.earlierWinner === W) options.push(() => pick([
      () => `That's a season sweep of ${L}.`,
      () => `${W} beat ${L} in Week ${m.earlierWeek} too.`,
      () => `${W} is 2-0 against ${L} this season.`,
    ]));
    if (m.seriesWinStreak >= 3) options.push(() => pick([
      () => `${W} has now beaten ${L} ${m.seriesWinStreak} straight times.`,
      () => `Make it ${m.seriesWinStreak} in a row over ${L}.`,
      () => `${L} hasn't beaten ${W} in their last ${m.seriesWinStreak} meetings (${m.allTimeSeries} all-time).`,
    ]));
    if (m.tags.includes("unlucky-loser")) options.push(() => pick([
      () => `${L}'s ${n2(m.loserScore)} would have beaten most teams this week.`,
      () => `${L} beat the league median (${n2(f.medianScore)}) and still lost. Brutal.`,
      () => `${L} has a right to be annoyed: ${n2(m.loserScore)} is usually a win.`,
    ]));
    if (m.tags.includes("lucky-winner")) options.push(() => pick([
      () => `${W}'s ${n2(m.winnerScore)} was below the league median. A win is a win.`,
      () => `${W} won with a below-median score. Good timing.`,
      () => `Against most of the league, ${n2(m.winnerScore)} loses. Against ${L} it was enough.`,
    ]));
    const wst = T[W]?.currentStreak, lst = T[L]?.currentStreak;
    if (wst && /^W/.test(wst) && Number(wst.slice(1)) >= 3) { mentioned.add(`streak:${W}`); options.push(() => pick([
      () => `${W} has won ${wst.slice(1)} straight.`,
      () => `That's ${wst.slice(1)} wins in a row for ${W}.`,
      () => `${W}'s winning streak is up to ${wst.slice(1)}.`,
    ])); }
    if (lst && /^L/.test(lst) && Number(lst.slice(1)) >= 3) { mentioned.add(`streak:${L}`); options.push(() => pick([
      () => `${L} has dropped ${lst.slice(1)} straight.`,
      () => `${L}'s losing streak hits ${lst.slice(1)}.`,
      () => `That's ${lst.slice(1)} losses in a row for ${L}.`,
    ])); }
    if (m.winnerScore === f.topScore.score) { mentioned.add("top"); options.push(() => pick([
      () => `${n2(m.winnerScore)} was the high score of the week.`,
      () => `Nobody scored more than ${W} this week.`,
    ])); }
    if (m.loserScore === f.lowScore.score) { mentioned.add("low"); options.push(() => pick([
      () => `${n2(m.loserScore)} was the low score of the week.`,
      () => `Nobody scored less than ${L} this week.`,
    ])); }
    if (m.type === "regular" && T[W] && T[L] && chance(0.5)) options.push(() => pick([
      () => `${W} moves to ${T[W].seasonRecord}; ${L} falls to ${T[L].seasonRecord}.`,
      () => `${W} is now ${T[W].seasonRecord}, ${L} ${T[L].seasonRecord}.`,
    ]));
    for (const o of options.slice(0, max)) out.push(o());
    return out.join(" ");
  }

  const para = [];
  const [lead, ...rest] = scored;

  // ----- lead -----
  const hook = lead.why.includes("upset") && chance(0.6)
    ? pick([() => "Nobody saw this one coming.", () => "The standings said one thing. The scoreboard said another.", () => "Throw out the records."])
    : lead.why.includes("revenge") && chance(0.5) ? (mentioned.add(`revenge:${lead.m.winner}`), pick([() => `${lead.m.winner} remembered Week ${lead.m.earlierWeek}.`, () => `${lead.m.winner} had been waiting since Week ${lead.m.earlierWeek} for this one.`]))
    : "";
  para.push([hook, gameLine(lead.m), context(lead.m, 3)].filter(Boolean).join(" "));

  // ----- next 1–2 biggest stories get their own paragraph -----
  const big = rest.filter((x) => x.score >= 30).slice(0, 2);
  for (const x of big) para.push(`${gameLine(x.m)} ${context(x.m, 2)}`.trim());

  // ----- the rest, quick hits -----
  const small = rest.filter((x) => !big.includes(x));
  if (small.length) {
    const lead2 = small.length > 1 ? pick([() => "Elsewhere:", () => "Around the league:", () => "The rest of the slate:", () => ""]) : "";
    para.push([lead2, ...small.map((x) => `${gameLine(x.m)}${chance(0.45) ? " " + context(x.m, 1) : ""}`.trim())].filter(Boolean).join(" "));
  }

  // ----- notes: anything notable not already covered -----
  const notes = [];
  if (!mentioned.has("top")) notes.push(pick([
    () => `${f.topScore.team} had the week's high score at ${n2(f.topScore.score)}.`,
    () => `High score honors go to ${f.topScore.team} (${n2(f.topScore.score)}).`,
  ]));
  if (!mentioned.has("low") && chance(0.7)) notes.push(pick([
    () => `${f.lowScore.team} brought up the rear with ${n2(f.lowScore.score)}.`,
    () => `Low score: ${f.lowScore.team}, ${n2(f.lowScore.score)}.`,
  ]));
  for (const s of f.streaks.filter((s) => s.status === "snapped" && s.length >= 4).slice(0, 2)) notes.push(pick([
    () => `${s.team}'s ${s.length}-game ${s.kind} streak is over.`,
    () => `So ends ${s.team}'s run of ${s.length} straight ${s.kind === "winning" ? "wins" : "losses"}.`,
  ]));
  for (const r of f.recordsSet.filter((r) => r.rank <= 10 && !mentioned.has(`rec:${r.team}:${r.list}`)).slice(0, 3))
    notes.push(recordLine(r, true));
  for (const p of (f.personalBests ?? []).filter((p) => !mentioned.has(`pb:${p.team}`))) notes.push(personalLine(p));
  if (notes.length) para.push(notes.join(" "));

  // ----- closing: where things stand -----
  const st = f.standings;
  const N = f.playoffN ?? 6;
  const champ = f.matchups.find((m) => m.placementGame === 1);
  if (champ) {
    para.push(pick([
      () => `That's a wrap on ${f.season}. Congratulations to ${champ.winner}. Everyone else has until next fall to get even.`,
      () => `${f.season} is in the books, and ${champ.winner} gets the bragging rights until next season.`,
    ]));
  } else if (st && f.finalRegularWeek) {
    const field = st.slice(0, N).map((x) => `${x.team} (${x.record})`).join(", ");
    para.push(pick([
      () => `That's the regular season. The playoff field: ${field}. ${st[N]?.team} just missed.`,
      () => `The regular season is over, and the field is set: ${field}. ${st[N]?.team} is the first team out.`,
      () => `Final regular-season standings put ${st[0].team} on top at ${st[0].record}. Playoff teams: ${field}.`,
    ]));
  } else if (st) {
    const left = f.regularSeasonWeeks ? f.regularSeasonWeeks - f.week : null;
    const gap = wins(st[N - 1]?.record) - wins(st[N]?.record);
    const leftTxt = left ? `With ${left} week${left > 1 ? "s" : ""} left, ` : "";
    const race = st[N] ? (gap === 0
      ? `${st[N - 1].team} and ${st[N].team} are tied at ${st[N - 1].record} for the last playoff spot`
      : `${st[N - 1].team} (${st[N - 1].record}) holds the last playoff spot, ${gap} game${gap > 1 ? "s" : ""} ahead of ${st[N].team}`) : "";
    para.push(pick([
      () => `${leftTxt}${st[0].team} (${st[0].record}) leads the league. ${race}.`,
      () => `Standings check: ${st[0].team} is on top at ${st[0].record}, and ${race}.`,
      () => `${race.charAt(0).toUpperCase() + race.slice(1)}. ${st[0].team} still sits first at ${st[0].record}.`,
    ]));
  } else if (f.type === "playoff") {
    const alive = f.matchups.filter((m) => m.type === "playoff" && !m.placementGame).map((m) => m.winner);
    if (alive.length) para.push(pick([
      () => `Still alive: ${alive.join(", ")}.`,
      () => `${alive.join(" and ")} move on.`,
    ]));
  }

  // ----- title -----
  const L1 = lead.m;
  const title = L1.placementGame === 1 ? pick([() => `${L1.winner} Wins the ${f.season} Title`, () => `${L1.winner}, Champion`])
    : lead.why.includes("record") ? pick([() => `${recBy(L1.winner)[0]?.team ?? recBy(L1.loser)[0]?.team} Makes the Record Book`, () => `A Week for the Record Book`])
    : lead.why.includes("upset") ? pick([() => `${L1.winner} Stuns ${L1.loser}`, () => `${L1.winner} Plays Spoiler`, () => `Upset Alert: ${L1.winner} Over ${L1.loser}`])
    : lead.why.includes("revenge") ? pick([() => `${L1.winner} Gets Even`, () => `Payback for ${L1.winner}`])
    : L1.margin < 5 ? pick([() => `${L1.winner} Survives ${L1.loser}`, () => `${L1.winner} by a Nose`])
    : L1.margin >= 35 ? pick([() => `${L1.winner} Flattens ${L1.loser}`, () => `No Mercy From ${L1.winner}`])
    : pick([() => `${L1.winner} Tops ${L1.loser}`, () => `${L1.winner} Leads the Way`]);
  const label = f.type === "regular" ? `Week ${f.week}` : f.type === "playoff" ? `Week ${f.week} Playoffs` : `Week ${f.week}`;
  return { title: `${f.season} ${label}: ${title}`, body: para.join("\n\n") };
}
