# Shootaz
Hard x core gamer

A fast first-person shooter that runs in the browser.

**Play:** open `docs/index.html` in Chrome or Edge, or serve `docs/` with GitHub Pages.

**Develop:** `npm install`, then `npm run dev`. `npm run build` rebuilds `docs/index.html`.

- `src/config.ts`: movement and gun tuning numbers
- `src/sim.ts`: game logic with no browser code, so a server can run it later
- `src/view.ts`: rendering
