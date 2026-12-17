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
      .filter((s) => s.len >= 2).sort((a, b) => b.len - a.len);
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
    return `<div class="team-head"><h1>${esc(name)}</h1>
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

  records(type = "regular") {
    const b = S.recordBook(games, type, 10);
    const ind = (list, k = "pf") => list.map((r, i) => `<li><i>${i + 1}</i><span>${teamLink(r.team)} <em>vs ${esc(r.opp)}</em></span><b>${f2(r[k])}</b><small>Wk ${r.week}, ${r.season}</small></li>`).join("");
    const gm = (list, k) => list.map((g, i) => `<li><i>${i + 1}</i><span>${teamLink(g.winner)} ${f2(g.wScore)} – ${f2(g.lScore)} ${esc(g.loser)}</span><b>${f2(g[k])}</b><small>Wk ${g.week}, ${g.season}</small></li>`).join("");
    const box = (t, inner) => `<div class="card"><h3>${t}</h3><ol class="rec">${inner}</ol></div>`;
    return `<h1>Record book</h1>
      <div class="controls"><select id="rt">${opts(["regular", "playoff"], type, (x) => (x === "regular" ? "Regular season" : "Playoffs"))}</select></div>
      <div class="grid">
        ${box("Most points in a game", ind(b.mostPoints))}${box("Fewest points in a game", ind(b.fewestPoints))}
        ${box("Highest combined score", gm(b.highestTotal, "total"))}${box("Lowest combined score", gm(b.lowestTotal, "total"))}
        ${box("Biggest blowouts", gm(b.biggestMargin, "margin"))}${box("Closest games", gm(b.smallestMargin, "margin"))}
        ${box("Fewest points in a win", ind(b.fewestInWin))}${box("Most points in a loss", ind(b.mostInLoss))}
      </div>`;
  },

  prestige() {
    const p = S.prestige(games);
    const max = p[0].score;
    return `<h1>Prestige power rankings</h1>
      <p class="muted">(1 + 0.2 × titles) × (reg. wins ÷ avg reg. pct × 0.1 + playoff wins ÷ avg playoff pct × 0.2) ÷ seasons</p>
      <div class="card wide">${p.map((t) => `
        <div class="pr"><i>${t.rank}</i><span>${teamLink(t.team)}${"★".repeat(t.titles) ? ` <em class="gold-t">${"★".repeat(t.titles)}</em>` : ""}</span>
        <div class="bar"><i style="width:${(t.score / max) * 100}%"></i></div><b>${t.score.toFixed(2)}</b>
        <small>${S.fmtRecord(t.reg)} · PO ${S.fmtRecord(t.playoffs)} · avg finish ${t.avgFinish ? t.avgFinish.toFixed(1) : "–"} · ${t.seasons} yr</small></div>`).join("")}
      </div>`;
  },
};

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
  else if (view === "records") html = views.records(arg || undefined);
  else if (view === "recaps") { const [s, w] = rest; html = views.recaps(s || undefined, w || undefined); }
  else html = (views[view] ?? views.home)();
  $("main").innerHTML = html;
  document.querySelectorAll("nav a").forEach((a) => a.classList.toggle("on", a.getAttribute("href").slice(1) === view));
  const go = (id, fn) => $(id)?.addEventListener("change", fn);
  go("tm", (e) => (location.hash = `team-${slug(e.target.value)}`));
  go("ss", (e) => (location.hash = `standings-${e.target.value}`));
  go("rt", (e) => (location.hash = `records-${e.target.value}`));
  go("rs", (e) => (location.hash = `recaps-${e.target.value}`));
  go("rw", (e) => (location.hash = `recaps-${$("rs").value}-${e.target.value}`));
  const hh = () => (location.hash = `h2h-${slug($("ha").value)}--${slug($("hb").value)}`);
  go("ha", hh); go("hb", hh);
}
addEventListener("hashchange", () => { render(); scrollTo(0, 0); });
render();
$("updated").textContent = `Through ${LATEST.season} Week ${LATEST.week}`;
