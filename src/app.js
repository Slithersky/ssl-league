// League site — renders every view from games.json using stats.js + recap.js.
import * as S from "./stats.js";
import { weekFacts, writeRecap, latestWeek } from "./recap.js";

const { games, recaps = {} } = window.LEAGUE;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const f2 = (n) => (n == null ? "–" : Number(n).toFixed(2));
const p3 = (n) => (n == null ? "–" : n.toFixed(3).replace(/^0/, ""));
const num1 = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const yrs = (list) => (list.length ? list.map((y) => `’${String(y).slice(2)}`).join(", ") : "–");
const ord = (n) => (n == null ? "–" : n + (["th", "st", "nd", "rd"][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10] ?? "th"));
const SHARED_TEAMS = window.LEAGUE.config?.sharedTeams ?? {};
S.setShared(SHARED_TEAMS);
S.setMedianGame(window.LEAGUE.config?.medianGame?.since);
const MED_SINCE = window.LEAGUE.config?.medianGame?.since;
// A shared team ("Scott & Alex") links to each person's page.
// People listed in config "hiddenPeople" stay in the games (their opponents' results need them) but get no page, link or ranking row.
const HIDDEN = new Set(window.LEAGUE.config?.hiddenPeople ?? []);
const personLink = (p) => (HIDDEN.has(p) ? esc(p) : `<a href="#team-${slug(p)}">${esc(p)}</a>`);
const teamLink = (t) => (SHARED_TEAMS[t] ? SHARED_TEAMS[t].map(personLink).join(" &amp; ") : personLink(t));
const SEEDS = window.LEAGUE.seeds ?? {}; // season -> team -> { seed, division } straight from ESPN
const TEAM_NAMES = window.LEAGUE.teamNames ?? {}; // season -> manager -> the team name they used that year
const teamNameOf = (season, team) => TEAM_NAMES[season]?.[team] ?? null;

// Seeded order for a season still in progress: ESPN's seeds first (division winners can be seeded above better records), everyone else by record.
const seedOf = (season, team) => SEEDS[season]?.[team]?.seed ?? null;
const bySeed = (season, st) => (st.some((s) => seedOf(season, s.team)) ? st.map((s, i) => ({ s, i })).sort((a, b) => (seedOf(season, a.s.team) ?? 99) - (seedOf(season, b.s.team) ?? 99) || a.i - b.i).map((x) => x.s) : st);
const byeCount = (season) => { const own = S.playoffByes(games, season); if (own != null) return own; const done = SEASONS.filter((y) => y < season && S.playoffByes(games, y) != null).pop(); return done ? S.playoffByes(games, done) : 0; };
// Drop hidden people from a ranked list and close up the numbering.
const dropHidden = (list) => { let n = 0; return list.filter((x) => !HIDDEN.has(x.team)).map((x) => (x.rank == null ? x : { ...x, rank: ++n })); };
const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const ALL_TEAMS = S.people(games).filter((p) => !HIDDEN.has(p)).sort(); // people, so a shared team shows up as each of its managers
const SEASONS = S.seasons(games);
const LATEST = latestWeek(games);
const PO_N = S.playoffSize(games, LATEST.season);
const SACKO_CFG = window.LEAGUE.config?.sacko ?? {}; // what this league calls its last-place award
const SK_LABEL = SACKO_CFG.label ?? "Sacko", SK_PLURAL = SACKO_CFG.plural ?? "Sackos";
const MIN_PRESTIGE = window.LEAGUE.config?.prestigeMinSeasons ?? 0; // seasons needed to be ranked in Prestige
const WW = window.LEAGUE.config?.weeklyWinner?.enabled ? window.LEAGUE.config.weeklyWinner : null; // weekly high-score money stat
const WW_LABEL = WW?.label ?? "Weekly winner";
const CURRENT = SEASONS.at(-1); // highlighted in the record book until next season starts
// Champion mark: a small trophy for leagues that set "champIcon": "trophy" (SSL's gold-football trophy), a gold star otherwise.
const TROPHY = `<svg class="tro" viewBox="0 0 20 26" aria-hidden="true"><ellipse class="g" cx="10" cy="6.4" rx="7" ry="4.5" transform="rotate(-30 10 6.4)"/><path class="l" d="M6.4 8.6 13.6 4.2M8.4 6.4l1 1.5M10.1 5.4l1 1.5M11.8 4.4l1 1.5"/><path class="g" d="M8.9 11.2h2.2l1.5 3.4H7.4z"/><rect class="b" x="3.4" y="14.6" width="13.2" height="1.6" rx=".4"/><rect class="b" x="4.8" y="16.2" width="1.8" height="5"/><rect class="b" x="13.4" y="16.2" width="1.8" height="5"/><path class="b" d="M3 21.2h14l1.4 3.8H1.6z"/></svg>`;
const CHAMP_ICON = window.LEAGUE.config?.champIcon === "trophy" ? TROPHY : "★";
const champMark = (n = 1, title = "Champion") => (n > 0 ? ` <em class="gold-t champ-m" title="${title}">${CHAMP_ICON.repeat(n)}</em>` : "");
const MOVES = window.LEAGUE.moves ?? null; // pickups, drops and trades (only for leagues with data/trades-raw.json)
const peopleOf = (t) => SHARED_TEAMS[t] ?? [t];
const signed = (n) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(1)}`;
const pName = (p) => `${esc(p.name)}${p.pos ? ` <em>${esc(p.pos)}</em>` : ""}`;
// Trades made and best trade per person (shared teams credit each manager).
function tradeRecords(rows) {
  const out = {};
  for (const x of rows) for (const p of peopleOf(x.team)) {
    const r = (out[p] ??= { team: p, n: 0, best: null });
    r.n += x.n;
    if (x.best && (!r.best || x.best.net > r.best.net)) r.best = x.best;
  }
  return Object.values(out);
}

// Every all-time top-10 entry (regular season and playoffs) set in the current season.
function currentAllTimers() {
  const labels = {
    mostPoints: "most points in a game", fewestPoints: "fewest points in a game", highestTotal: "highest combined score",
    lowestTotal: "lowest combined score", biggestMargin: "biggest blowout", smallestMargin: "closest game",
    fewestInWin: "fewest points in a win", mostInLoss: "most points in a loss",
  };
  const keyOf = { highestTotal: "total", lowestTotal: "total", biggestMargin: "margin", smallestMargin: "margin" };
  const out = [];
  for (const type of ["regular", "playoff"]) {
    for (const [k, list] of Object.entries(S.recordBook(games, type, 10))) {
      list.forEach((x, i) => {
        if (x.season !== CURRENT) return;
        const game = !x.team;
        out.push({
          rank: i + 1, type, list: labels[k], value: x[keyOf[k] ?? "pf"], week: x.week,
          who: game ? `${x.winner} ${f2(x.wScore)} – ${f2(x.lScore)} ${x.loser}` : x.team, team: x.team ?? x.winner,
        });
      });
    }
  }
  return out.sort((a, b) => a.rank - b.rank || a.week - b.week);
}
const opts = (list, sel, fmt = (x) => x) => list.map((x) => `<option value="${esc(x)}"${x == sel ? " selected" : ""}>${esc(fmt(x))}</option>`).join("");

function recapFor(season, week) {
  const key = `${season}-w${String(week).padStart(2, "0")}`;
  const stored = recaps[key];
  const facts = weekFacts(games, season, week);
  if (!facts) return null;
  return { facts, ...(stored ? { title: stored.title, body: stored.body } : writeRecap(facts)) };
}

function recapHTML(r) {
  const scores = r.facts.matchups.map((m) => `
    <li><span class="${m.tags.includes("upset") ? "tag" : ""}">${teamLink(m.winner)} <b>${f2(m.winnerScore)}</b></span>
    <span class="muted">def.</span> ${teamLink(m.loser)} ${f2(m.loserScore)}</li>`).join("");
  return `<h2 class="recap-title">${esc(r.title)}</h2>
    <ul class="scores">${scores}</ul>
    ${r.body.split(/\n\n+/).map((p) => `<p>${esc(p)}</p>`).join("")}`;
}

// ---------- Views ----------
const views = {
  home(season = LATEST.season, week = LATEST.week) {
    const champs = SEASONS.filter((y) => S.seasonComplete(games, y)).map((y) => {
      const f = S.finishes(games, y);
      const t = Object.keys(f).find((k) => f[k] === 1);
      const title = games.find((g) => g.season === y && g.placementGame === 1);
      return { y, t, tn: teamNameOf(y, t), note: title?.note };
    }).reverse();
    const st = S.seasonStandings(games, LATEST.season);
    const streaks = S.currentStreaks(games.filter((g) => g.season === LATEST.season))
      .filter((s) => s.len >= 2)
      // longest win streak at the top, longest losing streak at the bottom
      .sort((a, b) => (b.result === "W" ? b.len : -b.len) - (a.result === "W" ? a.len : -a.len));
    const rWeeks = [...new Set(games.filter((g) => g.season == season).map((g) => g.week))];
    if (!rWeeks.includes(Number(week))) week = rWeeks.at(-1);
    const r = recapFor(Number(season), Number(week));
    return `
    <section class="banners${champs.some((c) => c.tn) ? " has-tn" : ""}">${champs.map((c) => `
      <a class="banner" href="#team-${slug(c.t)}"${c.note ? ` title="${esc(c.note)}"` : ""}><span class="yr">${c.y}</span><span class="champ"${c.t.length > 8 ? ' style="font-size:19px"' : ""}>${esc(c.t)}</span>${c.tn ? `<span class="tn">${esc(c.tn)}</span>` : ""}<span class="lbl">Champion${c.note ? "*" : ""}</span></a>`).join("")}
    </section>${champs.filter((c) => c.note).map((c) => `<p class="muted small">*${c.y}: ${esc(c.note)}</p>`).join("")}
    <div class="cols">
      <article class="card"><div class="controls recap-pick"><select id="rs" aria-label="Season">${opts(SEASONS.slice().reverse(), season)}</select>
        <select id="rw" aria-label="Week">${opts(rWeeks, week, (w) => `Week ${w}`)}</select></div>${r ? recapHTML(r) : ""}</article>
      <aside>
        <div class="card"><h3>${LATEST.season} standings</h3>
          <table><thead><tr><th>#</th><th>Team</th><th>W-L</th><th>PF</th></tr></thead><tbody>
          ${(S.seasonComplete(games, LATEST.season) ? st : bySeed(LATEST.season, st)).map((s, i) => `<tr class="${i === PO_N - 1 ? "cut" : ""}"><td>${i + 1}</td><td>${teamLink(s.team)}${seedOf(LATEST.season, s.team) && seedOf(LATEST.season, s.team) <= byeCount(LATEST.season) ? " <em>bye</em>" : ""}</td><td>${S.fmtRecord(s.official)}</td><td>${f2(s.reg.pf)}</td></tr>`).join("")}
          </tbody></table><p class="muted small">Line marks the playoff cut (top ${PO_N}).${S.medianCounts(LATEST.season) ? " Records include the weekly vs. median game." : ""}</p></div>
        ${(() => {
          const at = currentAllTimers();
          return at.length ? `<div class="card"><h3>${CURRENT} all-timers</h3><ol class="rec at">${at.map((x) => `<li class="cur"><i>${x.rank}</i><span>${x.who.includes(" – ") ? esc(x.who) : teamLink(x.who)}</span><b>${f2(x.value)}</b><small>#${x.rank} all-time ${x.list}${x.type === "playoff" ? " (playoffs)" : ""} · Wk ${x.week}</small></li>`).join("")}</ol>
            <p class="small"><a href="#records">Record book →</a></p></div>` : "";
        })()}
        <div class="card"><h3>Hot &amp; cold</h3>
          ${streaks.map((s) => `<div class="streak ${s.result}"><span>${teamLink(s.team)}</span><b>${s.result}${s.len}</b></div>`).join("")}</div>
      </aside>
    </div>`;
  },

  standings(season = LATEST.season) {
    const done = S.seasonComplete(games, Number(season));
    const SD = SEEDS[Number(season)] ?? null, NB = byeCount(Number(season));
    const st0 = S.seasonStandings(games, Number(season)), st = done ? st0 : bySeed(Number(season), st0);
    const TN = st.some((s) => teamNameOf(Number(season), s.team)); // team names on file for this season
    const MED = S.medianCounts(Number(season)); // record includes the weekly vs. median game
    // Finished seasons mark the finish by tier: champion, 2nd and 3rd, made the playoffs, missed them, last place.
    const lastPlace = Math.max(...st.map((s) => s.finish ?? 0));
    const finishTier = (s) =>
      s.finish === 1 ? `<span class="fpill f1" title="Champion">${CHAMP_ICON === "★" ? "★" : TROPHY} 1st</span>`
      : s.finish === 2 ? `<span class="fpill f2" title="Runner-up">2nd</span>`
      : s.finish === 3 ? `<span class="fpill f3" title="Third place">3rd</span>`
      : s.playoffs.games ? `<span class="fpill fpo" title="Made the playoffs">${ord(s.finish)}</span>`
      : s.finish === lastPlace ? `<span class="fpill fsk" title="${esc(SK_LABEL)}">${ord(s.finish)} · ${esc(SK_LABEL)}</span>`
      : ord(s.finish);
    return `<h1>${season} standings</h1>
      <div class="controls"><select id="ss">${opts(SEASONS.slice().reverse(), season)}</select></div>
      <div class="card wide scroll"><table class="stack" data-sort><thead><tr>
        <th>${done ? "Finish" : "#"}</th>${SD ? "<th>Seed</th>" : ""}${TN ? "<th>Team</th><th>Owner</th>" : "<th>Team</th>"}<th>Record</th>${MED ? "<th>Head-to-head</th><th>vs. median</th>" : ""}<th>Pct</th>${MED ? "" : "<th>vs. median</th>"}<th>All-play</th><th>PF</th><th>PF avg</th><th>PA</th><th>Playoffs</th></tr></thead><tbody>
      ${st.map((s, i) => `<tr><td>${done ? finishTier(s) : i + 1}</td>${SD ? `<td>${SD[s.team]?.seed ?? "–"}${SD[s.team]?.seed && SD[s.team].seed <= NB ? " <em>bye</em>" : ""}</td>` : ""}${TN ? `<td>${esc(teamNameOf(Number(season), s.team) ?? "–")}</td><td>${teamLink(s.team)}</td>` : `<td>${teamLink(s.team)}</td>`}<td>${S.fmtRecord(s.official)}</td>${MED ? `<td>${S.fmtRecord(s.reg)}</td><td>${s.vsLeague ? `${s.vsLeague.w}-${s.vsLeague.l}` : "–"}</td>` : ""}<td>${p3(s.official.pct)}</td>
        ${MED ? "" : `<td>${s.vsLeague ? `${s.vsLeague.w}-${s.vsLeague.l}` : "–"}</td>`}<td>${s.allPlay ? S.fmtRecord(s.allPlay) : "–"}</td>
        <td>${f2(s.reg.pf)}</td><td>${f2(s.reg.pfAvg)}</td><td>${f2(s.reg.pa)}</td><td>${s.playoffs.games ? S.fmtRecord(s.playoffs) : "–"}</td></tr>`).join("")}
      </tbody></table></div>
      ${done ? `<p class="small tiers"><span class="fpill f1">Champion</span> <span class="fpill f2">Top 3</span> <span class="fpill fpo">Made the playoffs</span> <span class="fpill fsk">${esc(SK_LABEL)}</span></p>` : ""}
      <p class="muted small">${SD ? "Seeds are ESPN's own; division winners can be seeded above a better record. " : ""}${MED ? "Record is head-to-head plus the weekly vs. median game. " : ""}vs. median: a win each week you outscore the league median. All-play: your score against every team, every week.</p>`;
  },

  team(name = ALL_TEAMS[0]) {
    const p = S.teamProfile(games, name);
    const ww = WW ? S.weeklyWinnerTable(games, WW.scope) : null;
    const wr = ww?.list.find((x) => x.team === name);
    const streakTxt = (s) => s.runs.map((r) => `${r.start.season === r.end.season ? `Wk ${r.start.week}–${r.end.week}, ${r.end.season}` : `Wk ${r.start.week} ’${String(r.start.season).slice(2)} – Wk ${r.end.week} ’${String(r.end.season).slice(2)}`}`).join("; ");
    const rivals = ALL_TEAMS.filter((t) => t !== name).map((t) => ({ t, h: S.headToHead(games, name, t, true) }))
      .filter((x) => x.h.reg.games + x.h.playoffs.games > 0);
    const rv = S.rivalNotes(games, name, rivals.map((r) => r.t), 4, new Map(rivals.map((r) => [r.t, r.h]))); // reuse the head-to-heads above
    const vsTxt = (r) => (r.from.season === r.to.season ? `Wk ${r.from.week}–${r.to.week}, ${r.to.season}` : `Wk ${r.from.week} ’${String(r.from.season).slice(2)} – Wk ${r.to.week} ’${String(r.to.season).slice(2)}`);
    const mineR = S.seasonRatings(games).filter((x) => S.isPerson(x.team, name) && x.complete);
    const bestR = mineR[0];
    const pr = S.prestige(games, MIN_PRESTIGE).find((x) => x.team === name && x.rank);
    const vcAll = S.voaCareer(games, MIN_PRESTIGE), vc = vcAll.find((x) => x.team === name && x.rank);
    return `<div class="team-head"><h1>${esc(name)}</h1>${bestR ? `<a class="hof-badge" href="#rankings-${slug(name)}">Best season: #${bestR.rank} all-time (${bestR.season})</a>` : ""}${pr ? `<a class="hof-badge" href="#prestige">Prestige: #${pr.rank}</a>` : ""}
      <select id="tm">${opts(ALL_TEAMS, name)}</select></div>
      <div class="figs">
        <div><b>${p.titleSeasons.length}</b><span>Titles ${p.titleSeasons.length ? yrs(p.titleSeasons) : ""}</span></div>
        <div><b>${S.fmtRecord(p.regOfficial)}</b><span>Regular season (${p3(p.regOfficial.pct)})${MED_SINCE ? " · incl. median game" : ""}</span></div>
        <div><b>${S.fmtRecord(p.playoffs)}</b><span>Playoffs · ${p.playoffSeasons.length} trips</span></div>
        <div><b>${p.sackoSeasons.length}</b><span>${SK_PLURAL} ${yrs(p.sackoSeasons)}</span></div>
        ${wr ? `<div><b>${num1(wr.wins)}</b><span>${WW_LABEL}s · #${wr.rank} all-time</span></div>` : ""}
      </div>
      <div class="cols team-cols">
        <div><div class="card"><h3>Finish by season</h3>
          ${p.perSeason.map((s) => `<div class="fin"><span>${s.season}</span><div class="bar"><i style="width:${s.finish ? ((s.teamsInLeague + 1 - s.finish) / s.teamsInLeague) * 100 : 0}%" class="${s.finish === 1 ? "gold" : ""}"></i></div><b>${s.finish ? ord(s.finish) : "in progress"}${s.finish === 1 ? champMark() : ""}</b><em>${S.fmtRecord(s.official)}</em></div>`).join("")}
        </div>
        ${(() => {
        const rows = p.perSeason.filter((s) => teamNameOf(s.season, s.asTeam ?? name)).slice().reverse();
        return rows.length ? `<div class="card"><h3>Team names</h3><ul class="tnames">${rows.map((s) => `<li><span class="yr">${s.season}</span><span>${esc(teamNameOf(s.season, s.asTeam ?? name))}</span><em>${s.finish === 1 ? "Champion" : s.finish ? ord(s.finish) : ""}</em></li>`).join("")}</ul></div>` : "";
      })()}
        ${(() => {
          const lineup = MOVES?.allTime?.[name];
          if (!lineup?.length) return "";
          const order = ["QB", "RB", "WR", "TE", "FLEX", "OP", "D/ST", "K"];
          const rows = lineup.slice().sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot));
          const won = (y) => Object.entries(S.finishes(games, y)).some(([t, f]) => f === 1 && S.isPerson(t, name));
          const stars = (p) => { const n = p.seasons.filter(won).length; return champMark(n, `${n === 1 ? "Champion" : `${n}-time champion`} with ${esc(name)}`); };
          const span = (s) => (s.length === 1 ? String(s[0]) : s.at(-1) - s[0] === s.length - 1 ? `’${String(s[0]).slice(2)}–’${String(s.at(-1)).slice(2)}` : yrs(s)); // a range only when the seasons are back to back
          return `<div class="card"><h3>All-time team</h3><table class="atteam"><tbody>${rows.map((p) => `<tr><td class="muted">${esc(p.slot)}</td><td>${esc(p.name)}${p.slot !== p.pos ? ` <em class="muted">${esc(p.pos)}</em>` : ""}${stars(p)}</td><td>${f2(p.pts)}</td><td class="muted">${p.starts} starts · ${span(p.seasons)}</td></tr>`).join("")}</tbody></table><p class="muted small">Most points in ${esc(name)}'s starting lineup across every season since ${MOVES.seasons[0]}. ${CHAMP_ICON} a title season together.</p></div>`;
        })()}
        </div>
        <div><div class="card"><h3>Career notes</h3><dl>
          <dt>Seasons</dt><dd>${p.seasons.length} (${yrs(p.seasons)})</dd>
          <dt>Best / worst finish</dt><dd>${ord(p.bestFinish)} / ${ord(p.worstFinish)}</dd>
          ${p.coManaged.length ? `<dt>Co-managed</dt><dd>${p.coManaged.map((c) => `${c.season} as ${esc(c.team)}`).join(", ")}</dd>` : ""}
          <dt>Championship games</dt><dd>${p.finalsSeasons.length} ${p.finalsSeasons.length ? `(${yrs(p.finalsSeasons)})` : ""}</dd>
          <dt>${SK_LABEL} game appearances</dt><dd>${p.sackoGameSeasons.length} ${p.sackoGameSeasons.length ? `(${yrs(p.sackoGameSeasons)})` : ""}</dd>
          <dt>Best regular season</dt><dd>${S.fmtRecord(p.bestRecord.reg)} in ${p.bestRecord.season}</dd>
          <dt>Worst regular season</dt><dd>${S.fmtRecord(p.worstRecord.reg)} in ${p.worstRecord.season}</dd>
          ${vc ? `<dt>Career VOA</dt><dd>${vc.voa >= 0 ? "+" : "−"}${Math.abs(vc.voa * 100).toFixed(1)}% · #${vc.rank} of ${vcAll.filter((x) => x.rank).length}</dd>` : ""}
          <dt>Highest score</dt><dd>${f2(p.highGame.pf)} · Wk ${p.highGame.week}, ${p.highGame.season} vs ${esc(p.highGame.opp)}</dd>
          <dt>Lowest score</dt><dd>${f2(p.lowGame.pf)} · Wk ${p.lowGame.week}, ${p.lowGame.season} vs ${esc(p.lowGame.opp)}</dd>
          <dt>Longest win streak</dt><dd>${p.streaks.longestWin.len} (${streakTxt(p.streaks.longestWin)})</dd>
          ${wr ? `<dt>${WW_LABEL}s</dt><dd>${num1(wr.wins)} of ${wr.weeksPlayed} weeks (${p3(wr.pct)})${wr.bestSeason ? ` · best year ${wr.bestSeason.season} with ${num1(wr.bestSeason.n)}` : ""}</dd>
          <dt>Highest ${WW_LABEL.toLowerCase()} score</dt><dd>${wr.best ? `${f2(wr.best.score)} · Wk ${wr.best.week}, ${wr.best.season}` : "–"}</dd>` : ""}
          <dt>Longest losing streak</dt><dd>${p.streaks.longestLoss.len} (${streakTxt(p.streaks.longestLoss)})</dd>
        </dl></div>
        ${rv.rival || rv.nemesis ? `<div class="card"><h3>Rivalries</h3><dl>
          ${rv.rival ? `<dt>Biggest rival</dt><dd>${teamLink(rv.rival.opp)} · ${S.fmtRecord(rv.rival)} overall${rv.rival.playoffs ? `, ${rv.rival.playoffs} playoff meeting${rv.rival.playoffs > 1 ? "s" : ""}` : ""}</dd>` : ""}
          ${rv.nemesis ? `<dt>Nemesis</dt><dd>${teamLink(rv.nemesis.opp)} · ${S.fmtRecord(rv.nemesis)}</dd>` : ""}
          ${rv.victim ? `<dt>Favorite opponent</dt><dd>${teamLink(rv.victim.opp)} · ${S.fmtRecord(rv.victim)}</dd>` : ""}
          ${rv.longestWin ? `<dt>Longest win streak vs one team</dt><dd>${rv.longestWin.win.len} vs ${teamLink(rv.longestWin.opp)} (${vsTxt(rv.longestWin.win)})</dd>` : ""}
          ${rv.longestLoss ? `<dt>Longest losing streak vs one team</dt><dd>${rv.longestLoss.loss.len} vs ${teamLink(rv.longestLoss.opp)} (${vsTxt(rv.longestLoss.loss)})</dd>` : ""}
        </dl></div>` : ""}
        ${(() => {
          if (!MOVES) return "";
          const rec = tradeRecords(MOVES.tradeTotals ?? []).find((r) => r.team === name);
          const pick = MOVES.pickups.find((x) => S.isPerson(x.team, name));
          const drop = MOVES.drops.find((x) => S.isPerson(x.team, name));
          if (!rec && !pick) return "";
          return `<div class="card"><h3>Moves <a class="small" href="#moves-all-${slug(name)}">all →</a></h3><dl>
            ${rec ? `<dt>Trades made</dt><dd>${rec.n}</dd>` : ""}
            ${rec?.best ? `<dt>Best trade</dt><dd>Got ${rec.best.got.map(esc).join(", ")} for ${rec.best.gave.map(esc).join(", ")} (${rec.best.season}) · ${signed(rec.best.net)} above replacement</dd>` : ""}
            ${pick ? `<dt>Best pickup</dt><dd>${esc(pick.name)} · ${signed(pick.par)} above replacement (${pick.season})</dd>` : ""}
            ${drop ? `<dt>Drop that hurt most</dt><dd>${esc(drop.name)} · would have added ${signed(drop.cost)} points (${drop.season})</dd>` : ""}
          </dl></div>`;
        })()}</div>
      </div>
      <div class="card wide"><h3>Against everyone</h3><div class="scroll"><table><thead><tr><th>Opponent</th><th>Reg. season</th><th>Playoffs</th><th>PF avg</th><th>PA avg</th></tr></thead><tbody>
        ${rivals.map(({ t, h }) => `<tr><td><a href="#h2h-${slug(name)}--${slug(t)}">${esc(t)}</a></td><td class="${h.reg.pct > 0.5 ? "pos" : h.reg.pct < 0.5 ? "neg" : ""}">${S.fmtRecord(h.reg)}</td><td>${h.playoffs.games ? S.fmtRecord(h.playoffs) : "–"}</td><td>${f2(h.reg.pfAvg)}</td><td>${f2(h.reg.paAvg)}</td></tr>`).join("")}
      </tbody></table></div></div>`;
  },

  weekly() {
    if (!WW) return views.home();
    const { list, wins } = S.weeklyWinnerTable(games, WW.scope);
    const yrsList = SEASONS.filter((y) => wins.some((w) => w.season === y));
    const recent = wins.slice().reverse().slice(0, 14);
    const mx = Math.max(1, ...list.map((r) => r.wins));
    return `<h1>${WW_LABEL}s</h1>
      <div class="cols">
        <div class="card"><h3>All-time leaders</h3>
          ${list.map((r) => `<div class="wl"><span>${r.rank}</span><span class="wn">${teamLink(r.team)}</span><div class="bar"><i style="width:${(r.wins / mx) * 100}%" class="${r.rank === 1 ? "gold" : ""}"></i></div><b>${num1(r.wins)}</b><em>${p3(r.pct)}</em></div>`).join("")}
        </div>
        <div class="card"><h3>Latest weeks</h3><ul class="games">
          ${recent.map((w) => `<li class="W"><span>${w.season} Wk ${w.week} · ${teamLink(w.team)}${w.share < 1 ? " (tie)" : ""}</span><b>${f2(w.score)}</b></li>`).join("")}
        </ul></div>
      </div>
      <div class="card wide scroll"><h3>By season</h3><table><thead><tr><th>Team</th>${yrsList.map((y) => `<th>${String(y).slice(2)}</th>`).join("")}<th>Total</th></tr></thead><tbody>
        ${list.map((r) => `<tr><td>${teamLink(r.team)}</td>${yrsList.map((y) => `<td>${r.bySeason[y] ? num1(r.bySeason[y]) : ""}</td>`).join("")}<td><b>${num1(r.wins)}</b></td></tr>`).join("")}
      </tbody></table></div>
      <p class="muted small">Counts the highest score in the league each regular-season week. Weeks only count once every game in them is final.</p>`;
  },

  h2h(a = ALL_TEAMS[0], b = ALL_TEAMS[1] ?? ALL_TEAMS[0]) {
    const h = S.headToHead(games, a, b, true);
    const all = S.record(h.games);
    return `<h1>Head-to-head</h1>
      <div class="controls"><select id="ha">${opts(ALL_TEAMS, a)}</select><span class="muted">vs</span><select id="hb">${opts(ALL_TEAMS, b)}</select></div>
      <div class="vs card wide"><div><b>${all.w}</b>${esc(a)}</div><div class="mid">${all.games ? `${all.games} games${all.t ? `, ${all.t} tie` : ""}<br><span class="muted">Reg. ${S.fmtRecord(h.reg)} · Playoffs ${S.fmtRecord(h.playoffs)}</span>` : "Never met"}</div><div><b>${all.l}</b>${esc(b)}</div></div>
      ${all.games ? `<div class="cols"><div class="card"><h3>By season</h3><table><thead><tr><th>Season</th><th>Reg.</th><th>${esc(a)} avg</th><th>${esc(b)} avg</th><th>Playoffs</th></tr></thead><tbody>
        ${h.bySeason.map((s) => `<tr><td>${s.season}</td><td>${s.reg.games ? S.fmtRecord(s.reg) : "–"}</td><td>${f2(s.reg.pfAvg)}</td><td>${f2(s.reg.paAvg)}</td><td>${s.playoffs.games ? S.fmtRecord(s.playoffs) : "–"}</td></tr>`).join("")}
      </tbody></table></div>
      <div class="card"><h3>Every game</h3><ul class="games">${h.games.map((r) => `<li class="${r.result}"><span>${r.season} Wk ${r.week}${r.type !== "regular" ? ` · ${r.type}` : ""}</span><b>${f2(r.pf)} – ${f2(r.pa)}</b></li>`).join("")}</ul></div></div>` : ""}`;
  },

  records(type = "regular", season = "all", team = "all") {
    const pool = season === "all" ? games : games.filter((g) => g.season == season);
    const tm = team === "all" ? null : team;
    const b = S.recordBook(pool, type, 10, tm);
    const hl = (x) => (x.season === CURRENT && season != CURRENT ? ' class="cur"' : ""); // no shading when the page is that season
    const ind = (list, k = "pf") => list.map((r, i) => `<li${hl(r)}><i>${i + 1}</i><span>${teamLink(r.team)} <em>vs ${esc(r.opp)}</em></span><b>${f2(r[k])}</b><small>Wk ${r.week}, ${r.season}</small></li>`).join("");
    const gm = (list, k) => list.map((g, i) => `<li${hl(g)}><i>${i + 1}</i><span>${teamLink(g.winner)} ${f2(g.wScore)} – ${f2(g.lScore)} ${esc(g.loser)}</span><b>${f2(g[k])}</b><small>Wk ${g.week}, ${g.season}</small></li>`).join("");
    const box = (t, inner) => `<div class="card"><h3>${t}</h3>${inner ? `<ol class="rec">${inner}</ol>` : `<p class="muted">No games yet.</p>`}</div>`;
    const po = type === "playoff", sb = po ? null : S.seasonBook(pool, 10, tm), wins = S.streakBook(pool, "W", 10, tm, po), loss = S.streakBook(pool, "L", 10, tm, po);
    const pw = S.pairStreakBook(pool, "W", 10, tm, po), pl = S.pairStreakBook(pool, "L", 10, tm, po);
    const fmtAt = (r) => `Wk ${r.week}, ${r.season}`;
    const inCur = (t) => games.some((g) => g.season === CURRENT && (S.isPerson(g.team1, t) || S.isPerson(g.team2, t))); // still in the league this season
    const strk = (list) => list.map((x, i) => `<li${x.live && inCur(x.team) ? ' class="cur"' : ""}><i>${i + 1}</i><span>${teamLink(x.team)}${x.live && inCur(x.team) ? "*" : ""}</span><b>${x.len}</b><small>${fmtAt(x.from)} to ${fmtAt(x.to)}</small></li>`).join("");
    const pairs = (list) => list.map((x, i) => `<li${x.live && inCur(x.team) && inCur(x.opp) ? ' class="cur"' : ""}><i>${i + 1}</i><span>${teamLink(x.team)}${x.live && inCur(x.team) && inCur(x.opp) ? "*" : ""} <em>vs</em> ${teamLink(x.opp)}</span><b>${x.len}</b><small>${fmtAt(x.from)} to ${fmtAt(x.to)}</small></li>`).join("");
    const sea = (list, f) => list.map((x, i) => `<li${hl(x)}><i>${i + 1}</i><span>${teamLink(x.team)} <em>${x.season}${teamNameOf(x.season, x.team) ? ` · “${esc(teamNameOf(x.season, x.team))}”` : ""}</em></span><b>${f(x)}</b></li>`).join("");
    const extra = po
      ? `<h2 class="sub">Playoff streaks</h2><p class="muted small">Consecutive playoff games only (including streaks against one team), carrying over from one season to the next. Seasons a team missed the playoffs don't break a streak. * Still active.</p>
      <div class="grid">${box("Longest playoff win streaks", strk(wins))}${box("Longest playoff losing streaks", strk(loss))}${box("Playoff wins in a row vs one team", pairs(pw))}${tm ? box("Playoff losses in a row vs one team", pairs(pl)) : ""}</div>`
      : `<h2 class="sub">Streaks and seasons</h2><p class="muted small">Streaks count regular-season and playoff games together (head-to-head), and carry over from one season to the next. * Still active. Season marks count finished seasons only${MED_SINCE ? `; records include the weekly median game from ${MED_SINCE}` : ""}.</p>
      <div class="grid">${box("Longest win streaks", strk(wins))}${box("Longest losing streaks", strk(loss))}
        ${box("Longest win streaks vs one team", pairs(pw))}${tm ? box("Longest losing streaks vs one team", pairs(pl)) : ""}
                ${box("Most points in a season", sea(sb.mostSeasonPoints, (x) => f2(x.pf)))}${box("Fewest points in a season", sea(sb.fewestSeasonPoints, (x) => f2(x.pf)))}</div>`;
    const label = [season === "all" ? "All-time" : season, tm, type === "regular" ? "regular season" : "playoffs"].filter(Boolean).join(" · ");
    return `<h1>Record book</h1>
      <div class="controls">
        <select id="rt" aria-label="Game type">${opts(["regular", "playoff"], type, (x) => (x === "regular" ? "Regular season" : "Playoffs"))}</select>
        <select id="ry" aria-label="Season">${opts(["all", ...SEASONS.slice().reverse()], season, (x) => (x === "all" ? "All-time" : x))}</select>
        <select id="rtm" aria-label="Team">${opts(["all", ...ALL_TEAMS], team, (x) => (x === "all" ? "All teams" : x))}</select>
      </div>
      <p class="muted">${esc(label)}${season == CURRENT ? "" : ` · <span class="cur-key">${CURRENT}</span> highlighted`}</p>
      <div class="grid">
        ${box("Most points in a game", ind(b.mostPoints))}${box("Fewest points in a game", ind(b.fewestPoints))}
        ${box("Highest combined score", gm(b.highestTotal, "total"))}${box("Lowest combined score", gm(b.lowestTotal, "total"))}
        ${box("Biggest blowouts", gm(b.biggestMargin, "margin"))}${box("Closest games", gm(b.smallestMargin, "margin"))}
        ${box("Fewest points in a win", ind(b.fewestInWin))}${box("Most points in a loss", ind(b.mostInLoss))}
      </div>${extra}`;
  },

  moves(season = "all", team = "all") {
    if (!MOVES) return views.home();
    const tm = team === "all" ? null : team;
    const inS = (x) => season === "all" || x.season == season;
    const mine = (name) => !tm || S.isPerson(name, tm);
    const box = (t, inner, note = "") => `<div class="card"><h3>${t}</h3>${inner ? `<ol class="rec">${inner}</ol>` : `<p class="muted">Nothing yet.</p>`}${note}</div>`;
    const cur = (x) => (season === "all" && x.season === CURRENT ? ' class="cur"' : ""); // shade this season's entries only on the all-time view
    const when = (x) => (x.week ? `${x.season} Wk ${x.week}` : `${x.season} preseason`);
    // Trades: best by value added, and every trade (no won-lost records)
    const trades = (MOVES.trades ?? []).filter(inS).filter((t) => !tm || t.sides.some((s) => S.isPerson(s.team, tm)));
    const gotTxt = (s) => (s.got.length ? s.got.map((g) => `${pName(g)} <span class="muted">${signed(g.par)} · ${g.starts} start${g.starts === 1 ? "" : "s"}</span>`).join(", ") : `<span class="muted">draft picks or players not kept</span>`);
    const bestTrades = trades.filter((t) => t.graded).flatMap((t) => t.sides.filter((s) => s.net > 0 && mine(s.team)).map((s) => ({ t, s, o: t.sides.find((x) => x !== s) }))).sort((a, b) => b.s.net - a.s.net).slice(0, 10);
    // Pickups and drops
    const picks = MOVES.pickups.filter(inS).filter((x) => mine(x.team)).slice(0, 10);
    const drops = MOVES.drops.filter(inS).filter((x) => mine(x.team)).slice(0, 10);
    const label = [season === "all" ? `All-time (since ${MOVES.seasons[0]})` : season, tm].filter(Boolean).join(" · ");
    return `<h1>Players</h1>
      <div class="controls">
        <select id="my" aria-label="Season">${opts(["all", ...MOVES.seasons.slice().reverse()], season, (x) => (x === "all" ? "All-time" : x))}</select>
        <select id="mtm" aria-label="Team">${opts(["all", ...ALL_TEAMS], team, (x) => (x === "all" ? "All teams" : x))}</select>
      </div>
      <p class="muted">${esc(label)}</p>
      ${MOVES.hof && season === "all" ? `<h2 class="sub">Hall of Fame</h2><p class="muted small">The best single seasons at each position: points scored while in a manager's starting lineup, regular season and playoffs. ${CHAMP_ICON} won the title that year. <span class="cur-key">${CURRENT}</span> still in progress.</p>
      <div class="grid hof-grid">${Object.entries(MOVES.hof).map(([pos, list]) => {
        const l = list.filter((x) => mine(x.team)).slice(0, 5); // all-time only
        const champ = (x) => S.finishes(games, x.season)[x.team] === 1;
        return `<div class="card"><h3>${esc(pos)}</h3>${l.length ? `<ol class="rec">${l.map((x, i) => `<li${cur(x)}><i>${i + 1}</i><span>${esc(x.name)}${champ(x) ? champMark(1, "Won the title") : ""} <em>${x.season}</em></span><b>${f2(x.pts)}</b><small>${teamLink(x.team)} · ${x.starts} starts · ${f2(x.pts / x.starts)} a start</small></li>`).join("")}</ol>` : `<p class="muted">None yet.</p>`}</div>`;
      }).join("")}</div>` : ""}
      <h2 class="sub">Pickups</h2><p class="muted small">Pickups are graded on points above replacement: each week he started, his score minus what a low-end starter at his position scored that week (the average of the bottom third of starters there), which puts every position on one scale. Kickers and defenses are left out, since they get streamed every week. Drops show what he would have added to the team that cut him: each week after the drop, his score minus the lowest-scoring player that team actually started at a spot he could fill, as if they'd kept starting him, good weeks and bad. Weeks he sat on waivers unclaimed can't be counted. Regular season and playoffs only.</p>
      <div class="grid">
        ${box("Best pickups", picks.map((x, i) => `<li${cur(x)}><i>${i + 1}</i><span>${pName(x)} <em>by</em> ${teamLink(x.team)}</span><b class="pos">${signed(x.par)}</b><small>${when(x)} · ${f2(x.pts)} points in ${x.starts} start${x.starts === 1 ? "" : "s"}</small></li>`).join(""))}
        ${box("Drops that hurt", drops.map((x, i) => `<li${cur(x)}><i>${i + 1}</i><span>${pName(x)} <em>cut by</em> ${teamLink(x.team)}</span><b class="neg">${signed(x.cost)}</b><small>${when(x)} · would have outscored the starter in ${x.helped} of ${x.weeks} week${x.weeks === 1 ? "" : "s"} (${x.to.map(esc).join(", ")} had him)</small></li>`).join(""))}
      </div>
      <h2 class="sub">Best trades</h2><p class="muted small">Ranked by points above replacement added: what the new players added for the rest of that season, minus what the players sent away added for their new team. Deadline trades have fewer weeks to add up. Every trade is listed at the bottom of the page.</p>
      <div class="card wide">${bestTrades.length ? `<ol class="rec">${bestTrades.map(({ t, s, o }, i) => `<li${cur(t)}><i>${i + 1}</i><span>${teamLink(s.team)} <em>from</em> ${teamLink(o.team)} <em>· ${when(t)}</em></span><b class="pos">${signed(s.net)}</b><small><span class="tline">${teamLink(s.team)} got ${gotTxt(s)}</span><span class="tline">${teamLink(o.team)} got ${gotTxt(o)}</span></small></li>`).join("")}</ol>` : `<p class="muted">No graded trades.</p>`}</div>
      <h2 class="sub">Every trade</h2>
      <div class="card wide">${trades.length ? `<ul class="trades">${trades.map((t) => `<li><span class="yr">${when(t)}</span><div>${t.sides.map((s) => `<p>${teamLink(s.team)} got ${gotTxt(s)}</p>`).join("")}</div></li>`).join("")}</ul>` : `<p class="muted">No trades.</p>`}</div>`;
  },

  luck(season = "all") {
    const yr = season === "all" ? null : Number(season);
    const list = S.luck(games, yr);
    const max = Math.max(1, ...list.map((t) => Math.abs(t.luck)));
    const sign = (x) => { const n = Math.round(x * 10) / 10; return (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n).toFixed(1); };
    const best = S.luckiestSeasons(games);
    const seasonRow = (t) => `<li><span>${teamLink(t.team)} <em>${t.season}</em></span><b class="${t.luck > 0 ? "pos" : "neg"}">${sign(t.luck)}</b><small>${t.w}-${t.l} actual · ${t.expected.toFixed(1)} expected wins · all-play ${p3(t.apPct)}</small></li>`;
    return `<h1>Luck</h1>
      <div class="controls"><select id="ly" aria-label="Season">${opts(["all", ...SEASONS.slice().reverse()], season, (x) => (x === "all" ? "All-time" : x))}</select></div>
      <div class="card wide">
        <div class="lk lk-head"><span>Team</span><span>Unlucky ← → Lucky</span><span>Luck</span></div>
        ${list.map((t) => `<div class="lk"><span>${teamLink(t.team)}</span>
          <div class="dv"><i class="${t.luck >= 0 ? "up" : "dn"}" style="width:${(Math.abs(t.luck) / max) * 50}%"></i></div>
          <b class="${t.luck > 0 ? "pos" : t.luck < 0 ? "neg" : ""}">${sign(t.luck)}</b>
          <small>${t.w}-${t.l}${t.t ? "-" + t.t : ""} actual · ${t.expected.toFixed(1)} expected · all-play ${t.apW}-${t.apL}${t.apT ? "-" + t.apT : ""} (${p3(t.apPct)}) · opponents scored ${sign(t.paVsLeague)} vs. league avg${yr ? "" : ` · ${t.seasons} season${t.seasons > 1 ? "s" : ""}`}</small></div>`).join("")}
      </div>
      <div class="cols">
        <div class="card"><h3>Luckiest seasons ever</h3><ol class="rec lucky">${best.slice(0, 5).map(seasonRow).join("")}</ol></div>
        <div class="card"><h3>Most robbed seasons ever</h3><ol class="rec lucky">${best.slice(-5).reverse().map(seasonRow).join("")}</ol></div>
      </div>`;
  },

  rankings(team = "all") {
    const all = S.seasonRatings(games);
    const list = team === "all" ? dropHidden(all) : all.filter((x) => S.isPerson(x.team, team));
    const max = Math.max(...all.map((x) => Math.abs(x.rating)));
    const pctTxt = (i) => `${i >= 1 ? "+" : "−"}${Math.abs((i - 1) * 100).toFixed(1)}%`;
    const finTxt = (x) => !x.complete ? "in progress" : x.finish === 1 ? "Champion" : x.finish === 2 ? "Runner-up" : x.finish === x.nTeams ? SK_LABEL : x.finish ? `${ord(x.finish)} place` : "–";
    const sign = (n) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(1)}`;
    return `<h1>All-time rankings</h1>
      <div class="controls"><select id="rk" aria-label="Team">${opts(["all", ...ALL_TEAMS], team, (x) => (x === "all" ? "All teams" : x))}</select>
        <span class="small"><span class="key gold-k">Champion</span> <span class="key sacko-k">${SK_LABEL}</span> <span class="key cur-k">${CURRENT}, in progress</span></span></div>
      <div class="card wide rk">
        ${list.map((x) => `<div class="rr${x.finish === 1 ? " champ" : ""}${x.complete && x.finish === x.nTeams ? " sacko" : ""}${!x.complete ? " live" : ""}"><i>${x.rank}</i>
          <span>${teamLink(x.team)} <b class="yr">${x.season}</b> <em>${finTxt(x)}</em>${teamNameOf(x.season, x.team) ? ` <i class="tnm">“${esc(teamNameOf(x.season, x.team))}”</i>` : ""}</span>
          <div class="dv"><i class="${x.rating >= 0 ? "up" : "dn"}" style="width:${(Math.abs(x.rating) / max) * 50}%"></i></div>
          <b class="${x.rating >= 0 ? "pos" : "neg"}">${sign(x.rating)}</b>
          <small>${S.fmtRecord(x.official)} · ${f2(x.reg.pfAvg)} a game (${pctTxt(x.scoringIndex)} vs. league) · all-play ${S.fmtRecord(x.allPlay)}${x.playoffs.games ? ` · playoffs ${S.fmtRecord(x.playoffs)}, ${f2(x.playoffs.pfAvg)} a game` : ""}</small></div>`).join("")}
      </div>${MED_SINCE ? `<p class="muted small">Regular-season records include the weekly vs. median game from ${MED_SINCE} on.</p>` : ""}`;
  },

  voa(season = CURRENT) {
    if (season === "all") return views.voaCareer();
    season = Number(season);
    const list = S.voaSeason(games, season);
    const champ = Object.entries(S.finishes(games, season)).find(([, f]) => f === 1)?.[0];
    const star = (t) => (t === champ ? champMark() : "");
    const pct = (n) => `${n >= 0 ? "+" : "−"}${Math.abs(n * 100).toFixed(1)}%`;
    return `<h1>Value over average</h1>
      <div class="controls"><select id="vy" aria-label="Season">${opts(["all", ...SEASONS.slice().reverse()], season, (x) => (x === "all" ? "All-time" : x))}</select>
        <select id="vm" aria-label="Chart">${opts(["season", "rolling"], "season", (x) => (x === "season" ? "Season to date" : "Rolling 4 weeks"))}</select></div>
      <div class="card wide"><div class="elo-head"><h3 id="voa-title"></h3><span class="muted small">Hover a line to see who it is, click to follow it · ${CHAMP_ICON} season champion</span></div>
        <svg id="voa-chart" class="elo-chart" role="img" aria-label="Value over average by week"></svg></div>
      <div class="card wide scroll"><table class="elo-t voa-t" data-sort><thead><tr><th>#</th><th>Team</th><th>VOA</th><th>Last 4</th><th>Record</th></tr></thead><tbody>
          ${list.map((t, i) => `<tr data-team="${esc(t.team)}" tabindex="0"${i === 0 ? ' class="on"' : ""}><td>${i + 1}</td><td>${esc(t.team)}${star(t.team)}</td>
            <td><b class="${t.voa >= 0 ? "pos" : "neg"}">${pct(t.voa)}</b></td><td class="${t.last4 >= 0 ? "pos" : "neg"}">${pct(t.last4)}</td><td>${S.fmtRecord(t.rec)}</td></tr>`).join("")}
        </tbody></table></div>`;
  },

  voaCareer() {
    const list = dropHidden(S.voaCareer(games, MIN_PRESTIGE));
    const pct = (n) => `${n >= 0 ? "+" : "−"}${Math.abs(n * 100).toFixed(1)}%`;
    const cls = (n) => (n >= 0 ? "pos" : "neg");
    const allSeasons = S.seasons(games).flatMap((y) => S.voaSeason(games, y).filter((t) => !HIDDEN.has(t.team)).map((t) => ({ ...t, season: y })));
    const champOf = (t) => (Object.entries(S.finishes(games, t.season)).find(([, f]) => f === 1)?.[0] === t.team ? champMark() : "");
    const bestEver = allSeasons.slice().sort((a, b) => b.voa - a.voa).slice(0, 5);
    const worstEver = allSeasons.slice().sort((a, b) => a.voa - b.voa).slice(0, 5);
    return `<h1>Value over average</h1>
      <div class="controls"><select id="vy" aria-label="Season">${opts(["all", ...SEASONS.slice().reverse()], "all", (x) => (x === "all" ? "All-time" : x))}</select>
        <select id="vcm" aria-label="Chart">${opts(["career", "each"], "career", (x) => (x === "career" ? "Career to date" : "Each season"))}</select></div>
      <div class="card wide"><div class="elo-head"><h3 id="voa-title"></h3><span class="muted small">Hover a line to see who it is, click to follow it · career lines start at a manager's ${ord(CAREER_CHART_FROM)} season</span></div>
        <svg id="voa-chart" class="elo-chart" role="img" aria-label="Career value over average by season"></svg></div>
      <div class="card wide scroll"><h3>Career</h3><table class="stack vc-t elo-t"><thead><tr><th>#</th><th>Manager</th><th>Career VOA</th><th>Weeks</th><th>Seasons</th><th>Best season</th><th>Worst season</th><th>Latest</th></tr></thead><tbody>
        ${list.map((t, i) => `${t.rank == null && (i === 0 || list[i - 1].rank != null) ? `<tr><td colspan="8" class="muted">Fewer than ${MIN_PRESTIGE} seasons (not ranked)</td></tr>` : ""}<tr data-team="${esc(t.team)}" tabindex="0"><td>${t.rank ?? "–"}</td><td>${esc(t.team)}</td><td><b class="${cls(t.voa)}">${pct(t.voa)}</b></td><td>${t.weeks}</td><td>${t.seasons}</td>
          <td><span class="${cls(t.best.voa)}">${pct(t.best.voa)}</span> <em>${t.best.season}</em></td><td><span class="${cls(t.worst.voa)}">${pct(t.worst.voa)}</span> <em>${t.worst.season}</em></td>
          <td>${t.latest.season === CURRENT ? `<span class="${cls(t.latest.voa)}">${pct(t.latest.voa)}</span> <em>${t.latest.season}</em>` : "–"}</td></tr>`).join("")}
      </tbody></table></div>
      <div class="cols">
        <div class="card"><h3>Best seasons ever</h3><ol class="rec">${bestEver.map((t, i) => `<li><i>${i + 1}</i><span>${teamLink(t.team)}${champOf(t)} <em>${t.season}</em></span><b class="pos">${pct(t.voa)}</b><small>${S.fmtRecord(t.rec)}</small></li>`).join("")}</ol></div>
        <div class="card"><h3>Worst seasons ever</h3><ol class="rec">${worstEver.map((t, i) => `<li><i>${i + 1}</i><span>${teamLink(t.team)}${champOf(t)} <em>${t.season}</em></span><b class="neg">${pct(t.voa)}</b><small>${S.fmtRecord(t.rec)}</small></li>`).join("")}</ol></div>
      </div>
      <p class="muted small">Every regular-season and playoff week a manager has played, scored against that week's league average. Co-managed seasons count for each manager.${MIN_PRESTIGE ? ` Managers need ${MIN_PRESTIGE} seasons to be ranked.` : ""}</p>`;
  },

  prestige() {
    const p = dropHidden(S.prestige(games, MIN_PRESTIGE));
    const max = Math.max(...p.map((t) => t.score));
    return `<h1>Prestige power rankings</h1>
      <div class="card wide">${p.map((t, i) => `${t.rank == null && (i === 0 || p[i - 1].rank != null) ? `<h3 class="muted">Fewer than ${MIN_PRESTIGE} seasons</h3>` : ""}
        <div class="pr"><i>${t.rank ?? "–"}</i><span>${teamLink(t.team)}${champMark(t.titles, `${t.titles}-time champion`)}</span>
        <div class="bar"><i style="width:${(t.score / max) * 100}%"></i></div><b>${t.score.toFixed(2)}</b>
        <small>${S.fmtRecord(t.reg)} · PO ${S.fmtRecord(t.playoffs)} · avg finish ${t.avgFinish ? t.avgFinish.toFixed(1) : "–"} · ${t.seasons} yr</small></div>`).join("")}
      </div>`;
  },
};

// ---------- VOA charts: one line per team, the selected one highlighted ----------
// all: [{ team, pts: [{ x, v }] }], xs: every x value in order, tick: label for an x value.
// Returns the chart's scales so hovering can find the line under the pointer.
function drawLines(svg, xs, all, sel, tick = (x) => x) {
  const vals = all.flatMap((a) => a.pts.map((p) => p.v));
  const lo = Math.min(-0.1, ...vals) - 0.02, hi = Math.max(0.1, ...vals) + 0.02;
  const W = svg.clientWidth || 800, H = Math.max(220, Math.min(340, W * 0.4)), L = 46, R = 10, T = 10, B = 26;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("height", H);
  const x = (k) => L + (xs.indexOf(k) / Math.max(1, xs.length - 1)) * (W - L - R);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  let out = "";
  for (let v = Math.ceil(lo * 10) / 10; v <= hi; v += 0.1) out += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid${Math.abs(v) < 1e-9 ? " mid" : ""}"/><text x="${L - 6}" y="${y(v) + 4}" class="ax" text-anchor="end">${v > 0 ? "+" : ""}${Math.round(v * 100)}%</text>`;
  xs.forEach((k, i) => { if (W > 520 || xs.length < 12 || i % 2 === 0) out += `<text x="${x(k)}" y="${H - 8}" class="ax" text-anchor="middle">${tick(k)}</text>`; });
  const path = (pts) => pts.map((p, i) => `${i ? "L" : "M"}${x(p.x).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
  for (const a of all) if (a.team !== sel && a.pts.length) out += `<path d="${path(a.pts)}" class="ln" data-team="${esc(a.team)}"/>`;
  const sp = all.find((a) => a.team === sel)?.pts ?? [];
  if (sp.length) out += `<path d="${path(sp)}" class="ln sel" data-team="${esc(sel)}"/><circle cx="${x(sp.at(-1).x)}" cy="${y(sp.at(-1).v)}" r="4" class="dot"/>`;
  out += `<circle r="4" class="hdot" style="display:none"/>`;
  svg.innerHTML = out;
  return { last: sp.at(-1) ?? null, x, y, xs, all, W, H };
}
const pctS = (v) => `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1)}%`;
// Wire up a chart: redraw on resize, on the mode select, and when a table row or a line is picked.
// Hovering (or touching) the chart names the nearest line; clicking it selects that team.
function lineChart(rowSel, modeId, draw, tipTxt) {
  const svg = $("voa-chart");
  if (!svg) return;
  const rows = [...document.querySelectorAll(rowSel)];
  let mode = $(modeId)?.value, sel = rows[0]?.dataset.team, ro, geo = null, hov = null;
  const tip = document.createElement("div");
  tip.className = "chart-tip"; tip.hidden = true;
  svg.parentElement.style.position = "relative"; svg.parentElement.append(tip);
  const redraw = () => {
    if (!svg.isConnected) { ro?.disconnect(); return; }
    geo = draw(svg, mode, sel); hov = null;
    rows.forEach((r) => r.classList.toggle("on", r.dataset.team === sel));
  };
  const pick = (t) => { sel = t; redraw(); };
  // The line closest to the pointer at the nearest x position, if it's within 18px.
  const nearest = (ev) => {
    if (!geo) return null;
    const b = svg.getBoundingClientRect(), px = ((ev.clientX - b.left) / b.width) * geo.W, py = ((ev.clientY - b.top) / b.height) * geo.H;
    const xk = geo.xs.reduce((a, k) => (Math.abs(geo.x(k) - px) < Math.abs(geo.x(a) - px) ? k : a), geo.xs[0]);
    let best = null;
    for (const s of geo.all) {
      const p = s.pts.find((q) => q.x === xk);
      if (p) { const d = Math.abs(geo.y(p.v) - py); if (d < 18 && (!best || d < best.d)) best = { d, team: s.team, p }; }
    }
    return best && { ...best, cx: geo.x(xk), cy: geo.y(best.p.v), b };
  };
  const show = (ev) => {
    const n = nearest(ev);
    svg.querySelectorAll(".ln.hov").forEach((l) => l.classList.remove("hov"));
    const dot = svg.querySelector(".hdot");
    if (!n) { tip.hidden = true; if (dot) dot.style.display = "none"; hov = null; return; }
    hov = n.team;
    const ln = svg.querySelector(`.ln[data-team="${CSS.escape(n.team)}"]`);
    if (ln) { ln.classList.add("hov"); if (!ln.classList.contains("sel")) svg.insertBefore(ln, svg.querySelector(".ln.sel") ?? svg.querySelector(".hdot")); } // bring it above the other lines
    if (dot) { dot.setAttribute("cx", n.cx); dot.setAttribute("cy", n.cy); dot.style.display = ""; }
    tip.textContent = `${n.team} · ${tipTxt(n.p, mode)}`;
    tip.hidden = false;
    const sb = svg.getBoundingClientRect(), pb = svg.parentElement.getBoundingClientRect();
    tip.style.left = `${sb.left - pb.left + (n.cx / geo.W) * sb.width}px`;
    tip.style.top = `${sb.top - pb.top + (n.cy / geo.H) * sb.height}px`;
  };
  svg.addEventListener("pointermove", show);
  svg.addEventListener("pointerdown", show);
  svg.addEventListener("pointerleave", () => { tip.hidden = true; svg.querySelectorAll(".ln.hov").forEach((l) => l.classList.remove("hov")); const d = svg.querySelector(".hdot"); if (d) d.style.display = "none"; hov = null; });
  svg.addEventListener("pointerup", (ev) => { const n = nearest(ev); if (n && n.team !== sel) pick(n.team); }); // pointerup, not click: bringing a hovered line to the front cancels the click
  ro = new ResizeObserver(redraw); ro.observe(svg);
  $(modeId)?.addEventListener("change", (e) => { mode = e.target.value; redraw(); });
  rows.forEach((r) => {
    r.addEventListener("click", () => pick(r.dataset.team));
    r.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); pick(r.dataset.team); } });
  });
}

// Season chart: season-to-date or rolling 4-week value over average, by week.
function voaChart(season) {
  const list = S.voaSeason(games, Number(season));
  const weeks = [...new Set(list.flatMap((t) => t.weeks.map((w) => w.week)))].sort((a, b) => a - b);
  lineChart(".voa-t tr[data-team]", "vm", (svg, mode, sel) => {
    const all = list.map((t) => ({ team: t.team, pts: t.weeks.map((w, i) => {
      const win = mode === "season" ? t.weeks.slice(0, i + 1) : t.weeks.slice(Math.max(0, i - 3), i + 1);
      return { x: w.week, v: win.reduce((s, x) => s + x.voa, 0) / win.length };
    }) }));
    const g = drawLines(svg, weeks, all, sel);
    if (g.last) $("voa-title").textContent = `${sel} · ${pctS(g.last.v)} ${mode === "season" ? "season to date" : "last 4 weeks"}`;
    return g;
  }, (p, mode) => `${pctS(p.v)} ${mode === "season" ? "through" : "4 weeks to"} Wk ${p.x}`);
}

// Career chart: career VOA to date after each season (from a manager's 3rd season, before that one good or bad year swings it), or each season on its own.
const CAREER_CHART_FROM = 3;
function voaCareerChart(list) {
  lineChart(".vc-t tr[data-team]", "vcm", (svg, mode, sel) => {
    const all = list.map((t) => {
      let w = 0, sum = 0;
      const pts = t.bySeason.map((s, i) => { w += s.weeks; sum += s.voa * s.weeks; return { x: s.season, v: mode === "each" ? s.voa : sum / w, n: i + 1 }; });
      return { team: t.team, pts: mode === "each" ? pts : pts.filter((p) => p.n >= CAREER_CHART_FROM) };
    });
    const first = Math.min(...all.flatMap((t) => t.pts.map((p) => p.x))); // axis starts where the first line does
    const g = drawLines(svg, SEASONS.filter((y) => y >= first), all, sel, (y) => `’${String(y).slice(2)}`);
    $("voa-title").textContent = g.last ? `${sel} · ${pctS(g.last.v)} ${mode === "each" ? `in ${g.last.x}` : `career through ${g.last.x}`}` : `${sel} · not enough seasons yet`;
    return g;
  }, (p, mode) => `${pctS(p.v)} ${mode === "each" ? `in ${p.x}` : `career through ${p.x}`}`);
}

// ---------- Router (#home, #standings-2025, #team-ben, #h2h-jeremy--alex, #records-playoff, #recaps-2026-13) ----------
const bySlug = Object.fromEntries(ALL_TEAMS.map((t) => [slug(t), t]));
function render() {
  const h = location.hash.slice(1) || "home";
  const [view, ...rest] = h.split("-");
  const arg = rest.join("-");
  let html;
  if (view === "team") html = views.team(bySlug[arg] ?? ALL_TEAMS[0]);
  else if (view === "h2h") { const [a, b] = arg.split("--"); html = views.h2h(bySlug[a], bySlug[b]); }
  else if (view === "standings") html = views.standings(arg || undefined);
  else if (view === "records") { const [t, y, ...tm] = rest; const tn = tm.join("-"); html = views.records(t || undefined, y || undefined, tn && tn !== "all" ? bySlug[tn] : undefined); }
  else if (view === "luck") html = views.luck(arg || undefined);
  else if (view === "moves" || view === "players") { const [y, ...tm] = rest; const tn = tm.join("-"); html = views.moves(y || undefined, tn && tn !== "all" ? bySlug[tn] : undefined); }
  else if (view === "voa") html = views.voa(arg || undefined);
  else if (view === "rankings" || view === "hof" || view === "shame") html = views.rankings(arg && bySlug[arg] ? bySlug[arg] : undefined);
  else if (view === "recaps" || view === "home") { const [s, w] = rest; html = views.home(s || undefined, w || undefined); } // #recaps-… links still work
  else html = (views[view] ?? views.home)();
  $("main").innerHTML = html;
  document.querySelectorAll("table[data-sort]").forEach(makeSortable);
  document.querySelectorAll("nav a").forEach((a) => a.classList.toggle("on", a.getAttribute("href").slice(1) === (view === "recaps" ? "home" : view === "players" ? "moves" : view)));
  const go = (id, fn) => $(id)?.addEventListener("change", fn);
  go("tm", (e) => (location.hash = `team-${slug(e.target.value)}`));
  go("ss", (e) => (location.hash = `standings-${e.target.value}`));
  const rec = () => (location.hash = `records-${$("rt").value}-${$("ry").value}-${$("rtm").value === "all" ? "all" : slug($("rtm").value)}`);
  go("rt", rec); go("ry", rec); go("rtm", rec);
  go("ly", (e) => (location.hash = `luck-${e.target.value}`));
  const mv = () => (location.hash = `moves-${$("my").value}-${$("mtm").value === "all" ? "all" : slug($("mtm").value)}`);
  go("my", mv); go("mtm", mv);
  go("rk", (e) => (location.hash = e.target.value === "all" ? "rankings" : `rankings-${slug(e.target.value)}`));
  go("rs", (e) => (location.hash = `home-${e.target.value}`));
  go("rw", (e) => (location.hash = `home-${$("rs").value}-${e.target.value}`));
  if (view === "voa") { if (arg === "all") voaCareerChart(dropHidden(S.voaCareer(games, MIN_PRESTIGE))); else voaChart(arg || CURRENT); }
  go("vy", (e) => (location.hash = `voa-${e.target.value}`));
  const hh = () => (location.hash = `h2h-${slug($("ha").value)}--${slug($("hb").value)}`);
  go("ha", hh); go("hb", hh);
}

// Click a column header to sort a table (data-sort); a select stands in for the headers on phones, where they are hidden.
function makeSortable(t) {
  const heads = [...t.tHead.rows[0].cells], body = t.tBodies[0], orig = [...body.rows];
  const val = (tr, c) => {
    const s = (tr.cells[c]?.textContent ?? "").replace(/\u2212/g, "-").replace(/[★*]/g, "").trim();
    const m = s.match(/^(\d+)-(\d+)(?:-(\d+))?(?![\d.])/);
    if (m) { const g = +m[1] + +m[2] + +(m[3] ?? 0); return g ? (+m[1] + +(m[3] ?? 0) / 2) / g : 0; }
    const n = parseFloat(s.replace(/,/g, ""));
    return Number.isNaN(n) ? (s === "" || s === "–" ? null : s.toLowerCase()) : n;
  };
  const natural = (h) => /^(#|finish|seed|team|owner|manager)$/i.test(h.textContent.trim());
  let col = -1, dir = 1;
  const apply = (c, d) => {
    col = c; dir = d;
    heads.forEach((h, i) => h.setAttribute("aria-sort", i === c ? (d > 0 ? "ascending" : "descending") : "none"));
    const rows = c < 0 ? orig : orig.slice().sort((r1, r2) => {
      const a = val(r1, c), b = val(r2, c);
      if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1; // blanks stay last
      if (typeof a !== typeof b) return typeof a === "number" ? -1 : 1;
      return (a < b ? -1 : a > b ? 1 : 0) * d;
    });
    rows.forEach((r) => body.appendChild(r));
    if (sel) sel.value = String(c);
  };
  heads.forEach((h, i) => { h.classList.add("sortable"); h.addEventListener("click", () => apply(i, col === i ? -dir : natural(h) ? 1 : -1)); });
  const sel = document.createElement("select");
  sel.className = "sortm"; sel.setAttribute("aria-label", "Sort by");
  sel.innerHTML = `<option value="-1">Sort: default order</option>${heads.map((h, i) => `<option value="${i}">Sort: ${h.textContent.trim()}</option>`).join("")}`;
  sel.addEventListener("change", () => { const c = Number(sel.value); apply(c, c < 0 || natural(heads[c]) ? 1 : -1); });
  (t.closest(".scroll") ?? t).before(sel);
}
addEventListener("hashchange", () => { render(); scrollTo(0, 0); });
render();
$("updated").textContent = `Through ${LATEST.season} Week ${LATEST.week}`;
