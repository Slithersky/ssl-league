# SSL League History

The league's history site. Every stat is computed from one file: `data/games.json`.

## How it fits together

```
data/games.json        every game since 2017 (the old Game Log tab)
data/owners.json       ESPN teamId → league name (fill in once)
data/recaps/           saved AI-written weekly recaps (optional)
src/stats.js           the stats engine (replaces all the sheet formulas)
src/recap.js           finds a week's storylines + built-in recap writer
src/app.js, index.html the website
scripts/fetch-espn.mjs pulls new scores from ESPN
scripts/write-recap.mjs writes the weekly recap (uses Claude if ANTHROPIC_API_KEY is set)
scripts/build.mjs      bundles everything into docs/index.html
.github/workflows/weekly-update.yml  runs it all every Tuesday 8am Central
```

## Setup (one time)

1. **Install Node 22+** and create a GitHub repo with these files.
2. **Get your ESPN cookies** (league is private): log in to ESPN in Chrome → DevTools (F12) →
   Application → Cookies → `https://fantasy.espn.com` → copy the values of `espn_s2` and `SWID`.
   Don't paste them anywhere public. They're effectively your ESPN login.
3. **Map teams to names**: in a terminal in this folder:
   ```
   export ESPN_S2='...' ESPN_SWID='{...}'
   node scripts/fetch-espn.mjs 2026 --discover
   ```
   Put each teamId into `data/owners.json` (use `"overrides": {"2026": {"7": "Scott & Alex"}}` for one-season names).
4. **Test it**: `node scripts/fetch-espn.mjs` then `node scripts/build.mjs`, and open `docs/index.html`.
5. **Add GitHub secrets** (repo → Settings → Secrets and variables → Actions): `ESPN_S2`, `ESPN_SWID`,
   and optionally `ANTHROPIC_API_KEY` for AI-written recaps.
6. **Turn on GitHub Pages**: Settings → Pages → deploy from branch `main`, folder `/docs`
   (or add a Pages workflow). The site updates itself every Tuesday.

## Local commands

```
node scripts/build.mjs                 # rebuild the site
node scripts/write-recap.mjs 2026 13   # (re)write a specific week's recap  (--force to overwrite)
```
