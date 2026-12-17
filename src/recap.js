// Weekly recap: finds the storylines in a week, then writes them up.
// weekFacts() is the data; writeRecap() is the built-in (no-AI) writer.
import { teamRows, record, fmtRecord, recordBook, headToHead, round2 } from "./stats.js";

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
  const priorRec = (t) => record(seasonPrior.filter((r) => r.team === t));

  const scores = wk.flatMap((g) => [g.score1, g.score2]).sort((a, b) => a - b);
  const median = (scores[Math.floor((scores.length - 1) / 2)] + scores[Math.ceil((scores.length - 1) / 2)]) / 2;

  const matchups = wk.map((g) => {
    const t1Won = g.score1 >= g.score2;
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
      type: g.type, placementGame: g.placementGame ?? null,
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
    list.forEach((x, i) => { if (isThisWeek(x)) recordsSet.push({ list: labels[k], rank: i + 1, team: x.team ?? x.winner, value: x.pf ?? x.margin ?? x.total }); });
  }

  // Standings after this week
  const seasonRows = teamRows(after.filter((g) => g.season === season && g.type === "regular"));
  const standings = [...new Set(seasonRows.map((r) => r.team))]
    .map((t) => ({ team: t, ...record(seasonRows.filter((r) => r.team === t)) }))
    .sort((a, b) => b.pct - a.pct || b.pf - a.pf)
    .map((s, i) => ({ rank: i + 1, team: s.team, record: fmtRecord(s), pf: s.pf }));

  return {
    season, week, type: wk[0].type, medianScore: round2(median),
    matchups,
    gameOfTheWeek: matchups.slice().sort((a, b) => a.margin - b.margin)[0],
    blowout: byMargin[0],
    topScore: { team: top.team, score: top.pf },
    lowScore: { team: bottom.team, score: bottom.pf },
    streaks: streakNews,
    recordsSet,
    standings: wk[0].type === "regular" ? standings : null,
    finalRegularWeek: wk[0].type === "regular" && week === Math.max(0, ...games.filter((g) => g.season === season - 1 && g.type === "regular").map((g) => g.week)),
  };
}

// ---------- Built-in writer (no AI). Varies phrasing so it doesn't read like a form letter. ----------
const pick = (arr, seed) => arr[Math.abs(seed) % arr.length];
const seedOf = (s) => [...s].reduce((a, c) => a + c.charCodeAt(0), 0);

export function writeRecap(f) {
  const out = [];
  const label = f.type === "regular" ? `Week ${f.week}` : `Week ${f.week} (${f.type === "playoff" ? "Playoffs" : "Consolation"})`;
  const title = `${f.season} ${label}: ` + (f.matchups.find((m) => m.tags.includes("upset"))
    ? `${f.matchups.find((m) => m.tags.includes("upset")).winner} pulls the upset`
    : `${f.topScore.team} goes off for ${f.topScore.score.toFixed(2)}`);

  const g = f.gameOfTheWeek;
  if (g.margin >= 5) out.push(`No real nail-biters this week. The closest game was ${g.winner} over ${g.loser}, ${g.winnerScore.toFixed(2)}–${g.loserScore.toFixed(2)}.`);
  else out.push(
    pick([
      `The game of the week came down to the wire: ${g.winner} edged ${g.loser} ${g.winnerScore.toFixed(2)}–${g.loserScore.toFixed(2)}, a ${g.margin.toFixed(2)}-point margin.`,
      `If you only watched one matchup, it should've been ${g.winner} vs. ${g.loser}. ${g.winner} survived ${g.winnerScore.toFixed(2)}–${g.loserScore.toFixed(2)}.`,
    ], seedOf(g.winner + f.week)),
  );

  const b = f.blowout;
  if (b !== g) out.push(
    pick([
      `On the other end, ${b.winner} ran ${b.loser} off the field, ${b.winnerScore.toFixed(2)}–${b.loserScore.toFixed(2)}.`,
      `${b.loser} would like to forget this one: ${b.winner} won by ${b.margin.toFixed(2)}.`,
    ], seedOf(b.loser + f.week)),
  );

  for (const m of f.matchups.filter((m) => m.tags.includes("upset")))
    out.push(`Upset alert: ${m.winner} (${m.winnerRecordBefore}) took down ${m.loser} (${m.loserRecordBefore}).`);
  for (const m of f.matchups.filter((m) => m.tags.includes("unlucky-loser")))
    out.push(`Tough beat for ${m.loser}, who put up ${m.loserScore.toFixed(2)} (above the league median of ${f.medianScore.toFixed(2)}) and still lost.`);
  for (const m of f.matchups.filter((m) => m.tags.includes("lucky-winner")))
    out.push(`${m.winner} won with just ${m.winnerScore.toFixed(2)}. Sometimes the schedule is your best player.`);

  out.push(`High score of the week: ${f.topScore.team} with ${f.topScore.score.toFixed(2)}. Low score: ${f.lowScore.team} with ${f.lowScore.score.toFixed(2)}.`);

  for (const r of f.recordsSet.filter((r) => r.rank <= 5))
    out.push(`📖 Record book: ${r.team}'s ${Number(r.value).toFixed(2)} is now #${r.rank} all-time for ${r.list}.`);

  for (const s of f.streaks) {
    if (s.status === "snapped") out.push(`${s.team}'s ${s.length}-game ${s.kind} streak is over.`);
    else if (s.kind === "winning") out.push(`${s.team} is rolling: ${s.length} straight wins.`);
    else out.push(`${s.team} has now lost ${s.length} in a row.`);
  }

  for (const m of f.matchups.filter((m) => m.seriesWinStreak >= 4))
    out.push(`${m.winner} has beaten ${m.loser} ${m.seriesWinStreak} straight times (${m.allTimeSeries} all-time).`);

  if (f.standings) {
    const s = f.standings;
    if (f.finalRegularWeek) out.push(`That's a wrap on the regular season. ${s[0].team} (${s[0].record}) finishes on top, and the playoff field is set: ${s.slice(0, 6).map((x) => `${x.team} (${x.record})`).join(", ")}. ${s[6]?.team} just missed the cut.`);
    else out.push(`Standings: ${s[0].team} (${s[0].record}) sits on top. ${s[5] ? `${s[5].team} (${s[5].record}) holds the last playoff spot, with ${s[6]?.team} (${s[6]?.record}) right behind.` : ""}`);
  }
  return { title, body: out.join("\n\n") };
}
