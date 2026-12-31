# Shootaz handoff

Written 30 Dec 2026, after Prototype 5 (commit `cd55ff0`).

## The goal
A browser first-person shooter where movement, aim and gunplay are the main draw. Easy to pick up, fast but not overwhelming, and shared with friends and colleagues by link.

- **Performance is a priority:** hold well above 100 FPS with no choppiness.
- **Feel references:** Modern Warfare 2 (2009) is the pinnacle, without feeling like a CoD copy. Also Halo, Rust, Rob Run, and the feel of Rainbow Six Siege (not its slow strategy and camping).
- **Working style:** the owner is fairly new to AI and likes short build-and-playtest rounds. Start barebones, discuss unclear design ideas before building them.

## Where things stand
- All work is on branch `prototype-1`. `main` only has the initial commit.
- The owner plays by opening `docs/index.html` (sent to them as `Shootaz.html`). GitHub Pages was suggested but not confirmed set up.
- Owner's frame rate: about 165 FPS average, 6.3 ms worst on build 1; still 165 on build 3.
- **Build 5 has not had owner feedback yet.**

## What's in the game
- Sprint, crouch, slide, slide-hop, air strafing, mantle
- One rifle (VX-9): aim down sights (also while sprinting, slightly slower), fixed recoil pattern, headshots
- Q / E lean, gun follows to that side; the leaned head is hittable
- 100 health + 50 shield, both recover automatically
- Free-for-all vs 3 to 5 bots (Easy / Normal / Hard), first to 20; separate target range
- Kill feed, hit markers, synthesized sounds, rebindable keys, settings menu, FPS graph

## Current tuning (`src/config.ts`)
| | |
|---|---|
| Walk / sprint / sprint while aiming | 6.05 / 8.75 / 7.9 m/s |
| Fire interval | 0.08 s (750 rpm), 30 rounds |
| Body / head damage | 15 / 25 (10 / 6 shots, about 0.72 / 0.4 s) |
| Bloom: ADS / standing hip | 0 / 0.7 degrees |
| Health and shield recovery | after 4 s |

## Decisions, and why
- **Browser, not a client:** friends just click a link.
- **Crouch and slide:** owner likes them; leave movement mechanics alone for now.
- **Shield recharge button:** built, then dropped for automatic recovery.
- **Look-around and X shoulder swap:** replaced by Q / E lean.
- **Kill ding:** removed.
- **Headshot sound:** Crack Crunch, locked in (a Crack and Crunch blend, aiming for the standard Call of Duty style).
- **Bloom:** very low so strafe fights feel good. If the gun is too strong, adjust or add distance damage drop-off.
- **Sprint-aim slowdown:** keep for now, might go later.

## Open items
1. **Hitmarker sound** is Faint X for now, but the owner isn't sold on it. Alternatives (Thwack X, Cross, Thwack) are in the menu. Do not use ripped game audio.
2. **Check 10-shot kills** in strafe fights: good, or dragging?
3. **Gear economy (replaces classes):** the owner dropped the class idea for a Counter-Strike style system: kills earn points, points buy guns and equipment. Picking from a list of ideas now; only a handful will be built.
4. **Multiplayer:** wanted, not built.
5. **Sound and art libraries:** owner planned to supply these. Suggested: Sonniss GDC bundles, Freesound (CC0), Kenney, Quaternius, Mixamo.
6. Smarter bots later if needed.

## Code map
- `src/config.ts` tuning numbers
- `src/sim.ts` game logic, fixed 120 Hz, no browser code
- `src/bots.ts` bot AI and pathfinding; bots produce the same input as a player
- `src/view.ts` Three.js rendering
- `src/audio.ts` synthesized sounds
- `src/hitsounds.ts` hitmarker and headshot recipes, rendered once at start
- `src/main.ts` input, HUD, menu, game loop
- `src/world.ts` map boxes, targets, spawns
- `index.html` is the source page; `docs/index.html` is the built game

`npm install`, `npm run dev`, `npm run build`. Commit the rebuilt `docs/index.html` with source changes.

## Known gaps
- Multiplayer needs more than a server: view angles are changed outside the input struct (`look()` in `main.ts`, direct yaw/pitch writes in `bots.ts`), so move them into `Input`. It also needs an authoritative server, prediction and lag compensation. WebRTC data channels were the suggested transport.
- Other players' lean is not drawn (bots don't lean today).
- Bots stay on ground level, so raised platforms are safe spots.
- No automated tests in the repo. Checks so far were throwaway scripts: simulated matches and headless Chrome, which has no GPU, so it can't measure frame rate.
- Leftover unused `shield` values in `SKILL` in `config.ts`.
