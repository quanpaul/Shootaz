# Shootaz handoff

Written 30 Dec 2026, updated the same day after Prototype 15 (written 31 Dec).

## The goal
A browser first-person shooter where movement, aim and gunplay are the main draw. Easy to pick up, fast but not overwhelming, and shared with friends and colleagues by link.

- **Performance is a priority:** hold well above 100 FPS with no choppiness.
- **Feel references:** Modern Warfare 2 (2009) is the pinnacle, without feeling like a CoD copy. Also Halo, Rust, Rob Run, and the feel of Rainbow Six Siege (not its slow strategy and camping).
- **Working style:** the owner is fairly new to AI and likes short build-and-playtest rounds. Start barebones, discuss unclear design ideas before building them.

## Where things stand
- **Always push:** since 31 Dec the owner wants every finished round pushed to GitHub without asking, until they say otherwise.
- All work is on branch `prototype-1`. `main` only has the initial commit.
- The owner plays by opening `docs/index.html` (sent to them as `Shootaz.html`). GitHub Pages was suggested but not confirmed set up.
- Owner's frame rate: 165 FPS (their screen's rate) on builds 1, 3 and 12. A drop to 60 on builds 10 and 11 was their laptop running on battery, not the game. The Video tab has a speed test that spots this kind of cap. There is room for better graphics; the owner wants characters and models that don't look like walking Legos.
- **Build 6 (shop, guns, equipment, controllers)** got a "very nice" but no detailed notes. Owner playtested build 7 (mystery shop): "looking good". Build 8 (three maps): enjoyed, no favourite map yet, but Normal bots were far too strong and the VX-9 fired too fast; both changed in build 9. **Builds 9 to 12 (bots, multiplayer, duel maps, menu) have not had detailed feedback yet.** Build 5 got a brief "I like it so far"; whether the low bloom is too strong is still open.

- **Build 14 (characters, Graphics setting):** "I really like everything you added". On High it just starts to dip below 165 FPS in matches; Medium holds 165. The speed test said about 70, because it puts 8 characters at point-blank range, a much heavier scene than a match.
- **First real playtest with a friend (31 Dec, build 15):** the friend is on another network, on a MacBook, and they played matches with 5 bots. Friend's frame rate on Low went from about 70 in game 1 to 47 in game 2. He probably had heavy tabs open; no speed test or Mac model yet. Checked since: six online matches in a row on Low showed no build-up (memory 11 MB, same page nodes, listeners, sounds and graphics objects), our own code takes about 3 ms a frame, and the game rules don't slow down over long matches. So heat, battery mode or other tabs are likelier than a leak, but none of this was tested on a Mac or with a real graphics chip.
- **Owner is thinking of toning the models down "just a hair".** Not decided or started. Levels of detail are the sizes in `regions()` in `design/sculpt.js` (human, alien; then `npm run bodies`) and `q` in `src/robot.js`. On Low, resolution and edge smoothing (`antialias` is on at every setting) are likely better savings than simpler models.

## What's in the game
- Sprint, crouch, slide, slide-hop, air strafing, mantle, Q / E lean
- 100 health + 50 shield, both recover automatically
- **Abilities, one of three per slot,** picked on the Loadout tab or in the shop. Picks made mid-life start at the next respawn (owner's choice); on the range they swap at once. Owner wants short cooldowns because fights are quick; they count from the button press:
  - Movement (F): **Dash** 35 m/s, about 6 m from standing, 2 s, a kill refunds it. **Double Jump** one air jump that can turn sharply, plus unlimited wall jumps that give the air jump back; no cooldown; Space or F. **Dart** 2.5 times the speed for 2 s (sprint reaches 21.9 m/s), 5 s
  - Fight (X): **Siphon** 3 s, 35% of damage dealt comes back as shield up to 100, 6 s. **Overdrive** 4 s of double-speed reloads, swaps and aiming, 7 s. **Pulse** shows enemies within 28 m through walls for 1 s, and warns them, 5 s
  - Bots carry fixed mixes (`BOT_KITS`) and use all of them
- Free-for-all vs 1 to 5 bots (Easy / Normal / Hard), on Courtyard, Blockhouse or The Crown, plus two 1v1 maps, Three Lanes and High Ground (or a random one each match); the original test yard is now only the target range
- Menu with tabs along the top: Play (or Lobby), Loadout, Friends, Controls, Video, Sound, Progress. Matches can be left; online, everyone returns to the lobby after a match and the host starts the next one
- **Three playable characters:** human, robot, alien, picked on the Loadout tab (live previews) and shown to friends online. Bots wear a mix; target-range dummies are red robots
- **One Graphics setting:** High (default, owner's request), Medium, Low. It switches characters, surfaces, ground shadows and sharpness together (`QUALITY` in `view.ts`). High uses the Medium bodies past about 11 m (`DETAIL_RANGE`), closer when zoomed in. The speed test draws 8 characters at each setting, 3 close and 5 further back
- Match length is a menu setting; automatic is first to 10 for two players, 20 otherwise
- **Multiplayer:** one player hosts and gets a 5-letter room code, friends open the same file and type it in. Up to 8 players, bots optional, people can join or leave mid-match
- Shop with 16 guns in four branches plus the free VX-9, and 13 pieces of equipment
- Bots buy guns, switch by distance, and throw frag, flash, smoke, molotov and black hole; they also use decoys and plates
- Xbox and PlayStation controllers: play, menus, shop, vibration, optional aim assist, button names on screen
- Kill feed with weapon names, hit markers, synthesized sounds, rebindable keys, settings menu, FPS graph

## Current tuning (`src/config.ts`)
All guns, equipment, prices and timings are tables in this one file.

| | |
|---|---|
| Walk / sprint / sprint while aiming | 6.05 / 8.75 / 7.9 m/s |
| Points: kill / headshot bonus / dying / showpiece-carrier bonus | 100 / +25 / 10 / +50 |
| Gun prices: opener / mid / showpiece | 200 / 350 / 750 |
| Buying allowed | when dead, or after 3 s without shooting or being hit |
| Carry | two guns, two pieces of equipment |
| VX-9 | 600 rpm, 20 body / 33 head (8 / 5 shots, 0.7 / 0.4 s). Was 750 rpm, 15 / 25 |
| Hit shape (same for all characters, `HIT` in `sim.ts`) | head ball 0.17 m, chest column 0.29 m, legs column 0.22 m radius. Was boxes 0.66 m wide |
| Bots: seconds to kill a strafing player at 8 m | Easy 4.1, Normal 2.8, Hard 1.5 (aim tightened to make up for the slimmer hit shape) |

Branches (opener, two mids, showpiece). A mid or showpiece needs only the opener.
- Rush: SMG, Pump Shotgun, Nail Gun, Kickback Shotgun
- Precision: Marksman Rifle, Bolt Sniper, Burst Rifle, Railgun
- Heavy: LMG, Sticky Launcher, Arc Gun, Overheater
- Trickster: Hand Cannon, Ricochet Rifle, Echo Rifle, Boomerang Disc

## Decisions, and why
- **Browser, not a client:** friends just click a link.
- **Crouch and slide:** owner likes them; leave movement mechanics alone for now.
- **Shield recharge button:** built, then dropped for automatic recovery.
- **Look-around and X shoulder swap:** replaced by Q / E lean.
- **Kill ding:** removed.
- **Headshot sound:** Crack Crunch, locked in (a Crack and Crunch blend, aiming for the standard Call of Duty style).
- **Bloom:** very low so strafe fights feel good. If the gun is too strong, adjust or add distance damage drop-off.
- **Gear economy instead of classes:** owner's idea, Counter-Strike style. Guns are kept for the match, equipment is used up (owner agreed). Prices aim for: stomping gets a showpiece before halfway, doing well can get one, getting stomped almost never does.
- **Showpieces are different, not strictly better,** and pay a bonus to whoever kills the carrier, to limit snowballing.
- **First-time experience is a goal:** keep things simple, uncluttered and intuitive for new players.
- **Mystery shop:** only the four openers are shown at first; everything else is a blacked-out silhouette whose price shows on hover. Buying an opener in a match reveals its branch for good, and the first one also reveals the basic equipment. The target range only stocks what has been found. A "Show everything" switch at the top right of the shop turns the mystery off. Discoveries are saved in the browser; every match still starts with 0 points and no bought guns.
- **Maps are built for 1v1s:** short sight lines, staggered doors, no cross-map shots. Walls are taller than anyone can climb (`cap` in `world.ts`) so nobody snipes from the top. Spawns prefer places enemies can't see. Bots head for the busy middle only 25% of the time; more than that turned fights into pile-ups.
- **Blockhouse replaced Basket Weave:** owner's choice. The finished Basket Weave is in git history at commit `23d0102`. All six drafts are in `design/layouts.js`.
- **Bot aim:** the wobble grows up close and bots trail a moving target (`error` and `lag` in `SKILL`). Before this, the tighter maps made them much deadlier and strafing didn't help.
- **VX-9:** owner wanted a slower fire rate with more damage per shot. Kill time was kept about the same.
- **Lean works while sprinting** (owner's request), but not while sliding.
- **Multiplayer by direct browser connection, not a server on the owner's laptop:** nothing to install, no router setup, free. The host's game is the authority. Guests predict their own movement and shots, see others 83 ms in the past, and their shots are judged by what was on their screen (up to 0.4 s back).
- **Abilities instead of gun changes:** the owner wanted longer, more survivable fights without touching the guns. Guns switch with 1, 2 (either number row or pad) and the wheel; second equipment slot is T.
- **1v1 maps:** owner picked Three Lanes and High Ground from the drafts in `design/duels.js`.
- **Performance beats looks:** owner is happy to simplify models and graphics for speed.
- **Sprint-aim slowdown:** keep for now, might go later.

## Open items
1. **Accounts:** tabled by the owner (not ready for Supabase yet). Plan if it comes back: hosting plus an account service, emailed code instead of a password, guest play kept. `src/progress.ts` holds the object to sync.
2. **Owner notes still wanted on builds 6 to 10.** Ask about prices, favourite and least favourite guns, and controller feel.
3. **Balance to watch:** on the old open yard, bots did best with the Overheater and barely used the Kickback Shotgun. On the new, tighter maps the Kickback is now among their top guns. Bots are not people, so confirm by playing.
4. **Map feedback.** Bot matches (clean 1v1 kills / kills over 20 m / seconds from spawn to first fight): Courtyard 49 / 5% / 4.0, Blockhouse 54 / 1% / 4.5, The Crown 52 / 3% / 4.3; old yard 38 / 53% / 2.0. Expect a few points of noise.
5. **Multiplayer over the real internet:** first playtest happened on 31 Dec. Ask for the ping, any snapping back, and whether hits felt fair; none of that has been reported yet.
6. **Hitmarker sound** is Faint X for now, but the owner isn't sold on it. Alternatives are in the menu. Do not use ripped game audio.
7. **Next:** ask whether High now holds 165 FPS in matches. Then first-person hands and better guns, then map lighting and props. Reloads and gun kick don't show on other players yet.
8. **Multiplayer, later:** a relay (TURN) server for people whose networks block direct connections, a web link instead of sending the file, and a dedicated server if hosts' advantage or cheating ever matters.
9. **Sound and art libraries:** owner planned to supply these. Suggested: Sonniss GDC bundles, Freesound (CC0), Kenney, Quaternius, Mixamo.

10. **Ability balance to watch:** Dart may be too fast and Dash at 2 s may make escapes too easy. Ideas not built: Rewind, Slam, Phase, Parry, Last Stand.

## Code map
- `src/config.ts` tuning numbers, gun and equipment tables, prices
- `src/sim.ts` game logic, fixed 120 Hz, no browser code: movement, shooting, projectiles, equipment, shop rules
- `src/bots.ts` bot AI, pathfinding, shopping; bots produce the same input as a player
- `src/view.ts` Three.js rendering; all projectiles, tracers and effects are two instanced meshes
- `src/models.ts` gun models, each merged into one mesh
- `src/audio.ts` synthesized sounds, `src/hitsounds.ts` hitmarker and headshot recipes
- `src/pad.ts` controllers, `src/shop.ts` buy screen, `src/icons.ts` shop pictures, `src/progress.ts` saved discoveries
- `src/net.ts` multiplayer: rooms, sending inputs and snapshots, prediction, interpolation. Bump `VERSION` whenever a change makes old and new builds incompatible
- `src/main.ts` input, HUD, menu, game loop
- `src/world.ts` the maps: boxes, spawns, colours, targets
- `tests/sim.test.mts` checks every gun, item, shop rule and map
- `index.html` is the source page; `docs/index.html` is the built game

`npm install`, `npm run dev`, `npm test`, `npm run build`. Commit the rebuilt `docs/index.html` with source changes.

## Known gaps
- Multiplayer: PeerJS's free server introduces players and has no uptime promise; PeerJS also lists a free shared relay by default, but whether it works is unchecked, so some strict networks may not connect (Cloudflare's relay, 1,000 GB free a month, is the suggested replacement). Testing helpers: set `shootaz-lag` (`{"ms":60,"jitter":25}`) or `shootaz-broker` in localStorage. Hosts could cheat; fine among friends.
- Bots don't lean.
- Bots use stairs and drop off edges, but don't jump onto crates.
- Headless Chrome has no GPU, so frame rate has to come from the owner's machine.
- Controllers were only tested with simulated ones, never real hardware. Controller buttons can't be remapped yet.
- Bots don't use the grapple, impulse, swap, knife, wall or bounce pad.

## Character models
- **Save point, keep:** the owner wants to be able to go back to these models. Commit `583d006` has all three characters at High, Medium and Low as in Prototype 15 (`src/bodies/*.bin`, `src/robot.js`). Restore with `git checkout 583d006 -- src/bodies src/robot.js design/sculpt.js`. The comparison page's code is in commit `129d75f` (`design/bodies.js`, `design/models-page.html`), and the page itself is the owner's artifact "Shootaz character models": https://claude.ai/artifact/6EYAvdcwZxjrAkt2RYKWNB
- Double jump is a knees-up full spin with the head kept still, so aiming at it stays fair. Wall jump plants both feet on the wall (`tricks` in `view.ts`; `tuck` and `kick` in `characters.ts`).
- `src/characters.ts` loads and moves them. One skinned mesh and one draw call each, 15 shared bones (`src/rig.js`), no animation files: every pose (run in any direction, crouch, slide, jump, lean, aim, fall) is computed from position, speed and aim. The head is always drawn where head shots count.
- Human and alien are sculpted by `design/sculpt.js` and saved to `src/bodies/*.bin` with `npm run bodies`. The robot is built in the browser by `src/robot.js`.
- Triangles, human / robot / alien: high 120k / 84k / 103k, medium 30k / 19k / 26k, low 6.8k / 4.3k / 5.4k. The game file grew from 0.8 to 4 MB, mostly the High bodies.
- Characters are drawn once when loaded (`warm`), so the first one seen doesn't cause a stutter.
