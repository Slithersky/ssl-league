// SSL League site — renders every view from games.json using stats.js + recap.js.
import * as S from "./stats.js";
import { weekFacts, writeRecap, latestWeek } from "./recap.js";

const { games, recaps = {} } = window.LEAGUE;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const f2 = (n) => (n == null ? "–" : Number(n).toFixed(2));
const p3 = (n) => (n == null ? "–" : n.toFixed(3).replace(/^0/, ""));
const yrs = (list) => (list.length ? list.map((y) => `’${String(y).slice(2)}`).join(", ") : "–");
const ord = (n) => (n == null ? "–" : n + (["th", "st", "nd", "rd"][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10] ?? "th"));
const teamLink = (t) => `<a href="#team-${slug(t)}">${esc(t)}</a>`;
const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const ALL_TEAMS = S.teams(games).sort();
const SEASONS = S.seasons(games);
const LATEST = latestWeek(games);
const CURRENT = SEASONS.at(-1); // highlighted in the record book until next season starts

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
  home() {
    const champs = SEASONS.filter((y) => S.seasonComplete(games, y)).map((y) => {
      const f = S.finishes(games, y);
      return { y, t: Object.keys(f).find((k) => f[k] === 1) };
    }).reverse();
    const st = S.seasonStandings(games, LATEST.season);
    const streaks = S.currentStreaks(games.filter((g) => g.season === LATEST.season))
      .filter((s) => s.len >= 2)
      // longest win streak at the top, longest losing streak at the bottom
      .sort((a, b) => (b.result === "W" ? b.len : -b.len) - (a.result === "W" ? a.len : -a.len));
    const r = recapFor(LATEST.season, LATEST.week);
    return `
    <section class="banners">${champs.map((c) => `
      <a class="banner" href="#team-${slug(c.t)}"><span class="yr">${c.y}</span><span class="champ">${esc(c.t)}</span><span class="lbl">Champion</span></a>`).join("")}
    </section>
    <div class="cols">
      <article class="card">${r ? recapHTML(r) : ""}<p><a href="#recaps">All weekly recaps →</a></p></article>
      <aside>
        <div class="card"><h3>${LATEST.season} standings</h3>
          <table><thead><tr><th>#</th><th>Team</th><th>W-L</th><th>PF</th></tr></thead><tbody>
          ${st.map((s, i) => `<tr class="${i === 5 ? "cut" : ""}"><td>${i + 1}</td><td>${teamLink(s.team)}</td><td>${S.fmtRecord(s.reg)}</td><td>${f2(s.reg.pf)}</td></tr>`).join("")}
          </tbody></table><p class="muted small">Line marks the playoff cut (top 6).</p></div>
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

  recaps(season = LATEST.season, week = LATEST.week) {
    const weeks = [...new Set(games.filter((g) => g.season == season).map((g) => g.week))];
    if (!weeks.includes(Number(week))) week = weeks.at(-1);
    const r = recapFor(Number(season), Number(week));
    return `<h1>Weekly recaps</h1>
      <div class="controls"><select id="rs">${opts(SEASONS.slice().reverse(), season)}</select>
      <select id="rw">${opts(weeks, week, (w) => `Week ${w}`)}</select></div>
      <article class="card wide">${recapHTML(r)}</article>`;
  },

  standings(season = LATEST.season) {
    const st = S.seasonStandings(games, Number(season));
    const done = S.seasonComplete(games, Number(season));
    return `<h1>${season} standings</h1>
      <div class="controls"><select id="ss">${opts(SEASONS.slice().reverse(), season)}</select></div>
      <div class="card wide scroll"><table class="stack"><thead><tr>
        <th>${done ? "Finish" : "#"}</th><th>Team</th><th>Record</th><th>Pct</th><th>vs. median</th><th>All-play</th><th>PF</th><th>PF avg</th><th>PA</th><th>Playoffs</th></tr></thead><tbody>
      ${st.map((s, i) => `<tr><td>${done ? ord(s.finish) : i + 1}</td><td>${teamLink(s.team)}</td><td>${S.fmtRecord(s.reg)}</td><td>${p3(s.reg.pct)}</td>
        <td>${s.vsLeague ? `${s.vsLeague.w}-${s.vsLeague.l}` : "–"}</td><td>${s.allPlay ? S.fmtRecord(s.allPlay) : "–"}</td>
        <td>${f2(s.reg.pf)}</td><td>${f2(s.reg.pfAvg)}</td><td>${f2(s.reg.pa)}</td><td>${s.playoffs.games ? S.fmtRecord(s.playoffs) : "–"}</td></tr>`).join("")}
      </tbody></table></div>
      <p class="muted small">vs. median: a win each week you outscore the league median. All-play: your score against every team, every week.</p>`;
  },

  team(name = "Jeremy") {
    const p = S.teamProfile(games, name);
    const streakTxt = (s) => s.runs.map((r) => `${r.start.season === r.end.season ? `Wk ${r.start.week}–${r.end.week}, ${r.end.season}` : `Wk ${r.start.week} ’${String(r.start.season).slice(2)} – Wk ${r.end.week} ’${String(r.end.season).slice(2)}`}`).join("; ");
    const rivals = ALL_TEAMS.filter((t) => t !== name).map((t) => ({ t, h: S.headToHead(games, name, t) }))
      .filter((x) => x.h.reg.games + x.h.playoffs.games > 0);
    const mineR = S.seasonRatings(games).filter((x) => x.team === name && x.complete);
    const bestR = mineR[0];
    return `<div class="team-head"><h1>${esc(name)}</h1>${bestR ? `<a class="hof-badge" href="#rankings-${slug(name)}">Best season: #${bestR.rank} all-time (${bestR.season})</a>` : ""}
      <select id="tm">${opts(ALL_TEAMS, name)}</select></div>
      <div class="figs">
        <div><b>${p.titleSeasons.length}</b><span>Titles ${p.titleSeasons.length ? yrs(p.titleSeasons) : ""}</span></div>
        <div><b>${S.fmtRecord(p.reg)}</b><span>Regular season (${p3(p.reg.pct)})</span></div>
        <div><b>${S.fmtRecord(p.playoffs)}</b><span>Playoffs · ${p.playoffSeasons.length} trips</span></div>
        <div><b>${p.sackoSeasons.length}</b><span>Sackos ${yrs(p.sackoSeasons)}</span></div>
      </div>
      <div class="cols">
        <div class="card"><h3>Finish by season</h3>
          ${p.perSeason.map((s) => `<div class="fin"><span>${s.season}</span><div class="bar"><i style="width:${s.finish ? ((s.teamsInLeague + 1 - s.finish) / s.teamsInLeague) * 100 : 0}%" class="${s.finish === 1 ? "gold" : ""}"></i></div><b>${s.finish ? ord(s.finish) : "in progress"}</b><em>${S.fmtRecord(s.reg)}</em></div>`).join("")}
        </div>
        <div class="card"><h3>Career notes</h3><dl>
          <dt>Seasons</dt><dd>${p.seasons.length} (${yrs(p.seasons)})</dd>
          <dt>Best / worst finish</dt><dd>${ord(p.bestFinish)} / ${ord(p.worstFinish)}</dd>
          <dt>Championship games</dt><dd>${p.finalsSeasons.length} ${p.finalsSeasons.length ? `(${yrs(p.finalsSeasons)})` : ""}</dd>
          <dt>Sacko game appearances</dt><dd>${p.sackoGameSeasons.length} ${p.sackoGameSeasons.length ? `(${yrs(p.sackoGameSeasons)})` : ""}</dd>
          <dt>Best regular season</dt><dd>${S.fmtRecord(p.bestRecord.reg)} in ${p.bestRecord.season}</dd>
          <dt>Worst regular season</dt><dd>${S.fmtRecord(p.worstRecord.reg)} in ${p.worstRecord.season}</dd>
          <dt>Highest score</dt><dd>${f2(p.highGame.pf)} · Wk ${p.highGame.week}, ${p.highGame.season} vs ${esc(p.highGame.opp)}</dd>
          <dt>Lowest score</dt><dd>${f2(p.lowGame.pf)} · Wk ${p.lowGame.week}, ${p.lowGame.season} vs ${esc(p.lowGame.opp)}</dd>
          <dt>Longest win streak</dt><dd>${p.streaks.longestWin.len} (${streakTxt(p.streaks.longestWin)})</dd>
          <dt>Longest losing streak</dt><dd>${p.streaks.longestLoss.len} (${streakTxt(p.streaks.longestLoss)})</dd>
        </dl></div>
      </div>
      <div class="card wide"><h3>Against everyone</h3><div class="scroll"><table><thead><tr><th>Opponent</th><th>Reg. season</th><th>Playoffs</th><th>PF avg</th><th>PA avg</th></tr></thead><tbody>
        ${rivals.map(({ t, h }) => `<tr><td><a href="#h2h-${slug(name)}--${slug(t)}">${esc(t)}</a></td><td class="${h.reg.pct > 0.5 ? "pos" : h.reg.pct < 0.5 ? "neg" : ""}">${S.fmtRecord(h.reg)}</td><td>${h.playoffs.games ? S.fmtRecord(h.playoffs) : "–"}</td><td>${f2(h.reg.pfAvg)}</td><td>${f2(h.reg.paAvg)}</td></tr>`).join("")}
      </tbody></table></div></div>`;
  },

  h2h(a = "Jeremy", b = "Alex") {
    const h = S.headToHead(games, a, b);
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
    const hl = (x) => (x.season === CURRENT ? ' class="cur"' : "");
    const ind = (list, k = "pf") => list.map((r, i) => `<li${hl(r)}><i>${i + 1}</i><span>${teamLink(r.team)} <em>vs ${esc(r.opp)}</em></span><b>${f2(r[k])}</b><small>Wk ${r.week}, ${r.season}</small></li>`).join("");
    const gm = (list, k) => list.map((g, i) => `<li${hl(g)}><i>${i + 1}</i><span>${teamLink(g.winner)} ${f2(g.wScore)} – ${f2(g.lScore)} ${esc(g.loser)}</span><b>${f2(g[k])}</b><small>Wk ${g.week}, ${g.season}</small></li>`).join("");
    const box = (t, inner) => `<div class="card"><h3>${t}</h3>${inner ? `<ol class="rec">${inner}</ol>` : `<p class="muted">No games yet.</p>`}</div>`;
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
      </div>`;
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
    const list = team === "all" ? all : all.filter((x) => x.team === team);
    const max = Math.max(...all.map((x) => Math.abs(x.rating)));
    const pctTxt = (i) => `${i >= 1 ? "+" : "−"}${Math.abs((i - 1) * 100).toFixed(1)}%`;
    const finTxt = (x) => !x.complete ? "in progress" : x.finish === 1 ? "Champion" : x.finish === 2 ? "Runner-up" : x.finish === x.nTeams ? "Sacko" : x.finish ? `${ord(x.finish)} place` : "–";
    const sign = (n) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(1)}`;
    return `<h1>All-time rankings</h1>
      <div class="controls"><select id="rk" aria-label="Team">${opts(["all", ...ALL_TEAMS], team, (x) => (x === "all" ? "All teams" : x))}</select>
        <span class="small"><span class="key gold-k">Champion</span> <span class="key sacko-k">Sacko</span> <span class="key cur-k">${CURRENT}, in progress</span></span></div>
      <div class="card wide rk">
        ${list.map((x) => `<div class="rr${x.finish === 1 ? " champ" : ""}${x.complete && x.finish === x.nTeams ? " sacko" : ""}${!x.complete ? " live" : ""}"><i>${x.rank}</i>
          <span>${teamLink(x.team)} <b class="yr">${x.season}</b> <em>${finTxt(x)}</em></span>
          <div class="dv"><i class="${x.rating >= 0 ? "up" : "dn"}" style="width:${(Math.abs(x.rating) / max) * 50}%"></i></div>
          <b class="${x.rating >= 0 ? "pos" : "neg"}">${sign(x.rating)}</b>
          <small>${S.fmtRecord(x.reg)} · ${f2(x.reg.pfAvg)} a game (${pctTxt(x.scoringIndex)} vs. league) · all-play ${S.fmtRecord(x.allPlay)}${x.playoffs.games ? ` · playoffs ${S.fmtRecord(x.playoffs)}, ${f2(x.playoffs.pfAvg)} a game` : ""}</small></div>`).join("")}
      </div>`;
  },

  elo(focus) {
    const e = S.elo(games);
    const top = e.teams.filter((t) => t.active)[0]?.team;
    const sel = focus && e.teams.some((t) => t.team === focus) ? focus : top;
    const peaks = e.teams.map((t) => t.peak).sort((a, b) => b.elo - a.elo).slice(0, 5);
    const lows = e.teams.map((t) => t.low).sort((a, b) => a.elo - b.elo).slice(0, 5);
    const arrow = (n) => (Math.abs(n) < 1 ? `<span class="muted">–</span>` : n > 0 ? `<span class="pos">▲ ${n.toFixed(0)}</span>` : `<span class="neg">▼ ${Math.abs(n).toFixed(0)}</span>`);
    let rank = 0;
    return `<h1>Elo</h1>
      <div class="card wide"><div class="elo-head"><h3 id="elo-title">${esc(sel)}</h3><span class="muted small">Click a team to follow its line</span></div>
        <svg id="elo-chart" class="elo-chart" role="img" aria-label="Elo rating over time"></svg></div>
      <div class="cols">
        <div class="card"><table class="elo-t"><thead><tr><th>#</th><th>Team</th><th>Elo</th><th>Last 4</th><th>Peak</th></tr></thead><tbody>
          ${e.teams.map((t) => `<tr class="${t.active ? "" : "retired"}${t.team === sel ? " on" : ""}" data-team="${esc(t.team)}" tabindex="0">
            <td>${t.active ? ++rank : ""}</td><td>${esc(t.team)}${t.active ? "" : ` <span class="muted small">retired ${t.last.season}</span>`}</td>
            <td><b>${t.elo.toFixed(0)}</b></td><td>${t.active ? arrow(t.trend) : ""}</td><td>${t.peak.elo.toFixed(0)} <span class="muted small">’${String(t.peak.season).slice(2)}</span></td></tr>`).join("")}
        </tbody></table></div>
        <aside>
          <div class="card"><h3>Highest peaks</h3><ol class="rec">${peaks.map((p, i) => `<li><i>${i + 1}</i><span>${teamLink(p.team)}</span><b>${p.elo.toFixed(0)}</b><small>after Wk ${p.week}, ${p.season}</small></li>`).join("")}</ol></div>
          <div class="card"><h3>Lowest lows</h3><ol class="rec">${lows.map((p, i) => `<li><i>${i + 1}</i><span>${teamLink(p.team)}</span><b>${p.elo.toFixed(0)}</b><small>after Wk ${p.week}, ${p.season}</small></li>`).join("")}</ol></div>
          <div class="card"><h3>Biggest single-game jumps</h3><ol class="rec">${e.biggest.map((b, i) => `<li><i>${i + 1}</i><span>${teamLink(b.team)} <em>vs ${esc(b.opp)}</em></span><b class="pos">+${b.delta.toFixed(1)}</b><small>${f2(b.pf)}–${f2(b.pa)} · Wk ${b.week}, ${b.season}${b.type === "playoff" ? " · playoffs" : ""}</small></li>`).join("")}</ol></div>
        </aside>
      </div>`;
  },

  voa(season = CURRENT) {
    season = Number(season);
    const list = S.voaSeason(games, season);
    const pct = (n) => `${n >= 0 ? "+" : "−"}${Math.abs(n * 100).toFixed(1)}%`;
    const allSeasons = S.seasons(games).flatMap((y) => S.voaSeason(games, y).map((t) => ({ ...t, season: y })));
    const bestEver = allSeasons.slice().sort((a, b) => b.voa - a.voa).slice(0, 5);
    const worstEver = allSeasons.slice().sort((a, b) => a.voa - b.voa).slice(0, 5);
    return `<h1>Value over average</h1>
      <div class="controls"><select id="vy" aria-label="Season">${opts(SEASONS.slice().reverse(), season)}</select>
        <select id="vm" aria-label="Chart">${opts(["season", "rolling"], "season", (x) => (x === "season" ? "Season to date" : "Rolling 4 weeks"))}</select></div>
      <div class="card wide"><div class="elo-head"><h3 id="voa-title"></h3><span class="muted small">Click a team to follow its line</span></div>
        <svg id="voa-chart" class="elo-chart" role="img" aria-label="Value over average by week"></svg></div>
      <div class="cols">
        <div class="card"><table class="elo-t voa-t"><thead><tr><th>#</th><th>Team</th><th>VOA</th><th>Last 4</th><th>Record</th></tr></thead><tbody>
          ${list.map((t, i) => `<tr data-team="${esc(t.team)}" tabindex="0"${i === 0 ? ' class="on"' : ""}><td>${i + 1}</td><td>${esc(t.team)}</td>
            <td><b class="${t.voa >= 0 ? "pos" : "neg"}">${pct(t.voa)}</b></td><td class="${t.last4 >= 0 ? "pos" : "neg"}">${pct(t.last4)}</td><td>${S.fmtRecord(t.rec)}</td></tr>`).join("")}
        </tbody></table></div>
        <aside>
          <div class="card"><h3>Best seasons ever</h3><ol class="rec">${bestEver.map((t, i) => `<li><i>${i + 1}</i><span>${teamLink(t.team)} <em>${t.season}</em></span><b class="pos">${pct(t.voa)}</b><small>${S.fmtRecord(t.rec)}</small></li>`).join("")}</ol></div>
          <div class="card"><h3>Worst seasons ever</h3><ol class="rec">${worstEver.map((t, i) => `<li><i>${i + 1}</i><span>${teamLink(t.team)} <em>${t.season}</em></span><b class="neg">${pct(t.voa)}</b><small>${S.fmtRecord(t.rec)}</small></li>`).join("")}</ol></div>
        </aside>
      </div>`;
  },

  prestige() {
    const p = S.prestige(games);
    const max = p[0].score;
    return `<h1>Prestige power rankings</h1>
      <div class="card wide">${p.map((t) => `
        <div class="pr"><i>${t.rank}</i><span>${teamLink(t.team)}${"★".repeat(t.titles) ? ` <em class="gold-t">${"★".repeat(t.titles)}</em>` : ""}</span>
        <div class="bar"><i style="width:${(t.score / max) * 100}%"></i></div><b>${t.score.toFixed(2)}</b>
        <small>${S.fmtRecord(t.reg)} · PO ${S.fmtRecord(t.playoffs)} · avg finish ${t.avgFinish ? t.avgFinish.toFixed(1) : "–"} · ${t.seasons} yr</small></div>`).join("")}
      </div>`;
  },
};

// ---------- Elo chart (SVG, redrawn on resize; click a row to follow a team) ----------
function eloChart(initial) {
  const svg = $("elo-chart");
  if (!svg) return;
  const e = S.elo(games);
  const weeks = [...new Set(e.history.map((h) => `${h.season}:${h.week}`))];
  const xi = Object.fromEntries(weeks.map((w, i) => [w, i]));
  const series = Object.fromEntries(e.teams.map((t) => [t.team, e.history.filter((h) => h.team === t.team)]));
  const lo = Math.min(...e.history.map((h) => h.elo)) - 15, hi = Math.max(...e.history.map((h) => h.elo)) + 15;
  let sel = initial && series[initial] ? initial : e.teams.find((t) => t.active).team;
  let ro;
  function draw() {
    if (!svg.isConnected) { ro?.disconnect(); return; } // page changed
    const W = svg.clientWidth || 800, H = Math.max(240, Math.min(380, W * 0.42)), L = 40, R = 10, T = 10, B = 26;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("height", H);
    const x = (i) => L + (i / (weeks.length - 1)) * (W - L - R);
    const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    const path = (pts) => pts.map((h, i) => `${i ? "L" : "M"}${x(xi[`${h.season}:${h.week}`]).toFixed(1)},${y(h.elo).toFixed(1)}`).join("");
    const seasonsStart = S.seasons(games).map((yr) => ({ yr, i: weeks.findIndex((w) => w.startsWith(yr + ":")) })).filter((s) => s.i >= 0);
    let out = "";
    for (const v of [1400, 1500, 1600]) if (v > lo && v < hi) out += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid${v === 1500 ? " mid" : ""}"/><text x="${L - 6}" y="${y(v) + 4}" class="ax" text-anchor="end">${v}</text>`;
    seasonsStart.forEach((s, k) => {
      out += `<line x1="${x(s.i)}" x2="${x(s.i)}" y1="${T}" y2="${H - B}" class="grid"/>`;
      if (W > 520 || k % 2 === 0) out += `<text x="${x(s.i) + 3}" y="${H - 8}" class="ax">${W > 520 ? s.yr : "’" + String(s.yr).slice(2)}</text>`;
    });
    for (const [t, pts] of Object.entries(series)) if (t !== sel) out += `<path d="${path(pts)}" class="ln"/>`;
    const sp = series[sel];
    out += `<path d="${path(sp)}" class="ln sel"/>`;
    const last = sp.at(-1);
    out += `<circle cx="${x(xi[`${last.season}:${last.week}`])}" cy="${y(last.elo)}" r="4" class="dot"/>`;
    svg.innerHTML = out;
    $("elo-title").textContent = `${sel} · ${last.elo.toFixed(0)}`;
    document.querySelectorAll(".elo-t tr[data-team]").forEach((r) => r.classList.toggle("on", r.dataset.team === sel));
  }
  ro = new ResizeObserver(draw); ro.observe(svg);
  document.querySelectorAll(".elo-t tr[data-team]").forEach((r) => {
    const pickRow = () => { sel = r.dataset.team; draw(); };
    r.addEventListener("click", pickRow);
    r.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); pickRow(); } });
  });
}

// ---------- VOA chart: season-to-date or rolling 4-week value over average ----------
function voaChart(season) {
  const svg = $("voa-chart");
  if (!svg) return;
  const list = S.voaSeason(games, Number(season));
  const weeks = [...new Set(list.flatMap((t) => t.weeks.map((w) => w.week)))].sort((a, b) => a - b);
  let mode = "season", sel = list[0].team, ro;
  const seriesFor = (t) => t.weeks.map((w, i) => {
    const win = mode === "season" ? t.weeks.slice(0, i + 1) : t.weeks.slice(Math.max(0, i - 3), i + 1);
    return { week: w.week, v: win.reduce((s, x) => s + x.voa, 0) / win.length };
  });
  function draw() {
    if (!svg.isConnected) { ro?.disconnect(); return; }
    const all = list.map((t) => ({ team: t.team, pts: seriesFor(t) }));
    const vals = all.flatMap((a) => a.pts.map((p) => p.v));
    const lo = Math.min(-0.1, ...vals) - 0.02, hi = Math.max(0.1, ...vals) + 0.02;
    const W = svg.clientWidth || 800, H = Math.max(220, Math.min(340, W * 0.4)), L = 46, R = 10, T = 10, B = 26;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("height", H);
    const x = (wk) => L + ((weeks.indexOf(wk)) / Math.max(1, weeks.length - 1)) * (W - L - R);
    const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    let out = "";
    for (let v = Math.ceil(lo * 10) / 10; v <= hi; v += 0.1) out += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid${Math.abs(v) < 1e-9 ? " mid" : ""}"/><text x="${L - 6}" y="${y(v) + 4}" class="ax" text-anchor="end">${v > 0 ? "+" : ""}${Math.round(v * 100)}%</text>`;
    for (const wk of weeks) if (W > 520 || wk % 2) out += `<text x="${x(wk)}" y="${H - 8}" class="ax" text-anchor="middle">${wk}</text>`;
    const path = (pts) => pts.map((p, i) => `${i ? "L" : "M"}${x(p.week).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
    for (const a of all) if (a.team !== sel) out += `<path d="${path(a.pts)}" class="ln"/>`;
    const sp = all.find((a) => a.team === sel).pts;
    out += `<path d="${path(sp)}" class="ln sel"/><circle cx="${x(sp.at(-1).week)}" cy="${y(sp.at(-1).v)}" r="4" class="dot"/>`;
    svg.innerHTML = out;
    const v = sp.at(-1).v;
    $("voa-title").textContent = `${sel} · ${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1)}% ${mode === "season" ? "season to date" : "last 4 weeks"}`;
    document.querySelectorAll(".voa-t tr[data-team]").forEach((r) => r.classList.toggle("on", r.dataset.team === sel));
  }
  ro = new ResizeObserver(draw); ro.observe(svg);
  $("vm")?.addEventListener("change", (e) => { mode = e.target.value; draw(); });
  document.querySelectorAll(".voa-t tr[data-team]").forEach((r) => {
    const pickRow = () => { sel = r.dataset.team; draw(); };
    r.addEventListener("click", pickRow);
    r.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); pickRow(); } });
  });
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
  else if (view === "elo") html = views.elo(arg ? bySlug[arg] : undefined);
  else if (view === "voa") html = views.voa(arg || undefined);
  else if (view === "rankings" || view === "hof" || view === "shame") html = views.rankings(arg && bySlug[arg] ? bySlug[arg] : undefined);
  else if (view === "recaps") { const [s, w] = rest; html = views.recaps(s || undefined, w || undefined); }
  else html = (views[view] ?? views.home)();
  $("main").innerHTML = html;
  document.querySelectorAll("nav a").forEach((a) => a.classList.toggle("on", a.getAttribute("href").slice(1) === view));
  const go = (id, fn) => $(id)?.addEventListener("change", fn);
  go("tm", (e) => (location.hash = `team-${slug(e.target.value)}`));
  go("ss", (e) => (location.hash = `standings-${e.target.value}`));
  const rec = () => (location.hash = `records-${$("rt").value}-${$("ry").value}-${$("rtm").value === "all" ? "all" : slug($("rtm").value)}`);
  go("rt", rec); go("ry", rec); go("rtm", rec);
  go("ly", (e) => (location.hash = `luck-${e.target.value}`));
  go("rk", (e) => (location.hash = e.target.value === "all" ? "rankings" : `rankings-${slug(e.target.value)}`));
  go("rs", (e) => (location.hash = `recaps-${e.target.value}`));
  go("rw", (e) => (location.hash = `recaps-${$("rs").value}-${e.target.value}`));
  if (view === "elo") eloChart(bySlug[arg]);
  if (view === "voa") voaChart(arg || CURRENT);
  go("vy", (e) => (location.hash = `voa-${e.target.value}`));
  const hh = () => (location.hash = `h2h-${slug($("ha").value)}--${slug($("hb").value)}`);
  go("ha", hh); go("hb", hh);
}
addEventListener("hashchange", () => { render(); scrollTo(0, 0); });
render();
$("updated").textContent = `Through ${LATEST.season} Week ${LATEST.week}`;
