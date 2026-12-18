// Applies league rulings from league.config.json "resultOverrides" on top of the raw ESPN games.
// Example: { "season": 2022, "week": 17, "teams": ["Ashley","Emily"], "winner": "Emily", "note": "Ruled champion after ..." }
// Scores stay as played; the ruled winner gets the win (and the placement finish) instead.
export function applyOverrides(games, cfg) {
  for (const o of cfg.resultOverrides ?? []) {
    const g = games.find((x) => x.season === o.season && x.week === o.week && o.teams.includes(x.team1) && o.teams.includes(x.team2));
    if (!g) { console.warn(`Override not applied (no such game): ${JSON.stringify(o)}`); continue; }
    g.ruledWinner = o.winner;
    if (o.note) g.note = o.note;
    if (g.placementGame) {
      const top = Math.min(g.finish1, g.finish2), bottom = Math.max(g.finish1, g.finish2);
      g.finish1 = g.team1 === o.winner ? top : bottom;
      g.finish2 = g.team2 === o.winner ? top : bottom;
    }
  }
  return games;
}
