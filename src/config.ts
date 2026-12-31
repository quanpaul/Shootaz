// All "game feel" numbers live here. Units: metres, seconds, degrees.
export const TICK = 1 / 120;

export const MOVE = {
  walk: 6.05, sprint: 8.75, sprintAds: 7.9, ads: 3.8, crouch: 3.0,
  accel: 80, decel: 65,
  gravity: 22, jumpVel: 7.1, coyote: 0.1, jumpBuffer: 0.12,
  airAccel: 40, airWishCap: 1.2, airSteer: 1.6, maxSpeed: 14,
  slideMinSpeed: 6.7, slideBoost: 11, slideFriction: 8.5, slideEndSpeed: 4.2,
  slideMaxTime: 0.9, slideCooldown: 0.5, slideSteer: 1.2,
  mantleMin: 0.4, mantleMax: 1.35, mantleTime: 0.22,
  radius: 0.35, standHeight: 1.8, crouchHeight: 1.1, stepHeight: 0.35,
};

// 0 is the free rifle, 1 opens a branch, 2 is a mid gun, 3 is the showpiece.
export type Branch = 'rush' | 'precision' | 'heavy' | 'trickster';
export interface Gun {
  name: string; blurb: string; tier: 0 | 1 | 2 | 3; branch?: Branch;
  mag: number; reload: number; interval: number; auto: boolean;
  body: number; head: number; pellets?: number;
  drop?: [number, number, number];        // full damage until [0] m, falls to [2] x damage at [1] m
  adsTime: number; sprintToFire: number; zoom: number; scope?: boolean; noAds?: boolean;
  hipSpread: number; moveSpread: number; airSpread: number; adsSpread: number;
  kick: number; adsKick: number; sway: number; // sway scales the sideways recoil pattern
  recover: number; move: number;
  range?: number; speed?: number;         // speed makes it a visible projectile
  burst?: [number, number];               // shots, pause after
  charge?: number; pierce?: number; bounce?: number; echo?: number; push?: number; heat?: number;
  special?: 'nail' | 'sticky' | 'disc' | 'arc';
  ideal: [number, number];                // distance bots like to fight at
}
// Horizontal kick per shot. A fixed pattern, so it can be learned.
export const YAW_PATTERN = [0, 0.05, 0.08, 0.1, 0.14, 0.18, 0.12, 0, -0.14, -0.22, -0.26, -0.2, -0.1, 0.06, 0.18, 0.26, 0.22, 0.12, -0.08, -0.2, -0.24, -0.14, 0.04, 0.18, 0.24, 0.16, -0.04, -0.18, -0.2, -0.1];

const base = {
  auto: true, adsTime: 0.18, sprintToFire: 0.12, zoom: 0.25,
  hipSpread: 0.7, moveSpread: 0.2, airSpread: 0.5, adsSpread: 0,
  kick: 0.46, adsKick: 0.75, sway: 1, recover: 9, move: 1,
} as const;
const gun = (g: Partial<Gun> & Pick<Gun, 'name' | 'blurb' | 'tier' | 'mag' | 'reload' | 'interval' | 'body' | 'head' | 'ideal'>): Gun => ({ ...base, ...g });

// Everyone has 150 total (100 health + 50 shield), so 20 damage is an 8-shot kill.
export const GUNS = {
  vx9: gun({ name: 'VX-9 Rifle', blurb: 'Your free all-rounder', tier: 0, mag: 30, reload: 1.6, interval: 0.1, body: 20, head: 33, kick: 0.56, ideal: [6, 20] }),

  smg: gun({ name: 'SMG', blurb: 'Shreds up close, and you run faster', tier: 1, branch: 'rush', mag: 32, reload: 1.4, interval: 0.063, body: 14, head: 19, drop: [12, 28, 0.5], hipSpread: 0.9, kick: 0.34, sway: 1.2, adsTime: 0.14, sprintToFire: 0.06, move: 1.08, ideal: [3, 12] }),
  pump: gun({ name: 'Pump Shotgun', blurb: 'One or two blasts point blank', tier: 2, branch: 'rush', mag: 6, reload: 2.2, interval: 0.85, auto: false, body: 13, head: 17, pellets: 10, drop: [7, 18, 0.15], hipSpread: 3, moveSpread: 0, airSpread: 0, adsSpread: 2.1, kick: 2.6, sway: 0, ideal: [2, 7] }),
  nail: gun({ name: 'Nail Gun', blurb: 'Slow nails you have to lead, almost no recoil', tier: 2, branch: 'rush', mag: 40, reload: 1.7, interval: 0.085, body: 17, head: 26, special: 'nail', speed: 60, kick: 0.08, sway: 0.2, hipSpread: 0.6, ideal: [4, 14] }),
  kickback: gun({ name: 'Kickback Shotgun', blurb: 'The blast launches you: aim down to fly', tier: 3, branch: 'rush', mag: 2, reload: 1.4, interval: 0.32, auto: false, body: 14, head: 18, pellets: 12, drop: [6, 15, 0.12], hipSpread: 4, moveSpread: 0, airSpread: 0, adsSpread: 3.2, kick: 3.4, sway: 0, push: 11, move: 1.04, ideal: [1, 6] }),

  marksman: gun({ name: 'Marksman Rifle', blurb: 'One shot per click, rewards rhythm', tier: 1, branch: 'precision', mag: 14, reload: 1.8, interval: 0.2, auto: false, body: 40, head: 62, zoom: 0.45, hipSpread: 1.6, kick: 1.1, sway: 0.6, adsTime: 0.22, ideal: [14, 34] }),
  bolt: gun({ name: 'Bolt Sniper', blurb: 'Headshots kill, body shots nearly do', tier: 2, branch: 'precision', mag: 5, reload: 2.4, interval: 1.1, auto: false, body: 120, head: 200, zoom: 0.68, scope: true, hipSpread: 4, moveSpread: 1, airSpread: 3, kick: 3, sway: 0, adsTime: 0.28, move: 0.95, ideal: [18, 50] }),
  burst: gun({ name: 'Burst Rifle', blurb: 'Three quick shots per click', tier: 2, branch: 'precision', mag: 30, reload: 1.7, interval: 0.055, auto: false, burst: [3, 0.22], body: 19, head: 31, zoom: 0.35, kick: 0.42, sway: 0.5, ideal: [9, 26] }),
  rail: gun({ name: 'Railgun', blurb: 'Hold to charge, shoots through thin walls', tier: 3, branch: 'precision', mag: 4, reload: 2.3, interval: 0.45, body: 130, head: 200, charge: 0.7, pierce: 1.3, zoom: 0.55, scope: true, hipSpread: 1.5, kick: 2.4, sway: 0, adsTime: 0.25, move: 0.95, ideal: [14, 45] }),

  lmg: gun({ name: 'LMG', blurb: 'Huge magazine, slow on its feet', tier: 1, branch: 'heavy', mag: 90, reload: 3.4, interval: 0.085, body: 17, head: 27, hipSpread: 1.4, moveSpread: 0.6, kick: 0.42, sway: 0.9, adsTime: 0.3, sprintToFire: 0.22, move: 0.88, ideal: [8, 26] }),
  sticky: gun({ name: 'Sticky Launcher', blurb: 'Plant up to three, then press aim to detonate', tier: 2, branch: 'heavy', mag: 3, reload: 1.7, interval: 0.4, auto: false, body: 115, head: 115, special: 'sticky', speed: 24, noAds: true, hipSpread: 0, moveSpread: 0, airSpread: 0, kick: 1.2, sway: 0, ideal: [6, 16] }),
  arc: gun({ name: 'Arc Gun', blurb: 'Short lightning that jumps to a second enemy', tier: 2, branch: 'heavy', mag: 45, reload: 1.8, interval: 0.1, body: 16, head: 16, special: 'arc', range: 12, hipSpread: 0, moveSpread: 0, airSpread: 0, kick: 0.05, sway: 0.3, ideal: [2, 9] }),
  overheat: gun({ name: 'Overheater', blurb: 'No magazine: fires faster as it heats, until it locks', tier: 3, branch: 'heavy', mag: 0, reload: 0, interval: 0.115, heat: 0.021, body: 14, head: 22, hipSpread: 1.1, kick: 0.26, sway: 0.8, adsTime: 0.24, move: 0.94, ideal: [5, 22] }),

  cannon: gun({ name: 'Hand Cannon', blurb: 'Six big, slow shots', tier: 1, branch: 'trickster', mag: 6, reload: 1.5, interval: 0.36, auto: false, body: 55, head: 95, drop: [18, 40, 0.6], hipSpread: 0.8, kick: 2.2, sway: 0, adsTime: 0.14, move: 1.04, ideal: [5, 18] }),
  ricochet: gun({ name: 'Ricochet Rifle', blurb: 'Bullets bounce once and hit harder after', tier: 2, branch: 'trickster', mag: 28, reload: 1.6, interval: 0.09, body: 15, head: 24, bounce: 1.6, kick: 0.4, ideal: [6, 20] }),
  echo: gun({ name: 'Echo Rifle', blurb: 'Every shot fires again half a second later', tier: 2, branch: 'trickster', mag: 24, reload: 1.7, interval: 0.13, body: 18, head: 28, echo: 0.5, kick: 0.5, ideal: [7, 22] }),
  disc: gun({ name: 'Boomerang Disc', blurb: 'Can hit going out and coming back', tier: 3, branch: 'trickster', mag: 1, reload: 0, interval: 0.25, auto: false, body: 80, head: 125, special: 'disc', speed: 36, noAds: true, hipSpread: 0, moveSpread: 0, airSpread: 0, kick: 0.8, sway: 0, move: 1.05, ideal: [5, 20] }),
} satisfies Record<string, Gun>;
export type GunId = keyof typeof GUNS;
export const gunInfo = (id: GunId): Gun => GUNS[id];

export const BRANCHES: { id: Branch; name: string; guns: GunId[] }[] = [
  { id: 'rush', name: 'Rush', guns: ['smg', 'pump', 'nail', 'kickback'] },
  { id: 'precision', name: 'Precision', guns: ['marksman', 'bolt', 'burst', 'rail'] },
  { id: 'heavy', name: 'Heavy', guns: ['lmg', 'sticky', 'arc', 'overheat'] },
  { id: 'trickster', name: 'Trickster', guns: ['cannon', 'ricochet', 'echo', 'disc'] },
];

export interface Gear { name: string; blurb: string; price: number; branch?: Branch; instant?: boolean; uses?: number; }
export const GEAR = {
  frag: { name: 'Frag', blurb: 'Hold to cook it', price: 50 },
  flash: { name: 'Flashbang', blurb: 'Look away or go blind', price: 40 },
  smoke: { name: 'Smoke', blurb: 'Blocks sight, bots too', price: 40 },
  plate: { name: 'Armor Plate', blurb: '+50 shield until you die', price: 75, instant: true },
  knife: { name: 'Throwing Knife', blurb: 'One-hit kill, pick it back up', price: 60 },
  grapple: { name: 'Grapple Hook', blurb: 'Two pulls', price: 75, branch: 'rush', instant: true, uses: 2 },
  impulse: { name: 'Impulse Grenade', blurb: 'Throws everyone, no damage', price: 40, branch: 'rush' },
  wall: { name: 'Pocket Wall', blurb: 'Instant cover, can be shot down', price: 60, branch: 'precision', instant: true },
  decoy: { name: 'Decoy', blurb: 'A fake you that runs and shoots', price: 50, branch: 'precision', instant: true },
  molotov: { name: 'Molotov', blurb: 'Sets the floor on fire', price: 75, branch: 'heavy' },
  hole: { name: 'Black Hole', blurb: 'Drags players in', price: 90, branch: 'heavy' },
  swap: { name: 'Swap Grenade', blurb: 'Trade places with whoever it hits', price: 60, branch: 'trickster' },
  pad: { name: 'Bounce Pad', blurb: 'Anyone can use it', price: 50, branch: 'trickster', instant: true },
} satisfies Record<string, Gear>;
export type GearId = keyof typeof GEAR;
export const gearInfo = (id: GearId): Gear => GEAR[id];

export const ECON = {
  tier: [0, 200, 350, 750],                // price by gun tier
  kill: 100, head: 25, death: 10, bounty: 50, // bounty: victim was carrying a showpiece
  calm: 3,                                 // seconds without shooting or being hit before you can buy
};
// Abilities: everyone picks one for moving and one for fighting, before the match or whenever they die.
export type MoveId = 'dash' | 'double' | 'dart';
export type FightId = 'siphon' | 'overdrive' | 'pulse';
export type Kit = [MoveId, FightId];
export const MOVE_IDS: MoveId[] = ['dash', 'double', 'dart'], FIGHT_IDS: FightId[] = ['siphon', 'overdrive', 'pulse'];
export const ABILITY: Record<MoveId | FightId, { name: string; blurb: string }> = {
  dash: { name: 'Dash', blurb: 'A quick burst any way you move. A kill makes it ready again.' },
  double: { name: 'Double Jump', blurb: 'Jump again in mid-air, and kick off walls as often as you like.' },
  dart: { name: 'Dart', blurb: 'Run 2.5 times as fast for 2 seconds.' },
  siphon: { name: 'Siphon', blurb: 'For 3 seconds, the damage you deal refills your shield.' },
  overdrive: { name: 'Overdrive', blurb: 'For 4 seconds, reload, switch guns and aim twice as fast.' },
  pulse: { name: 'Pulse', blurb: 'See nearby enemies through walls for a moment. They hear it.' },
};
export const DOUBLE = { jump: 8, speed: 7.5, kick: 7.8, off: 7.5, reach: 0.4, gap: 0.18 }; // kick: height off a wall, off: push away from it, gap: seconds between kicks
export const DART = { time: 2, times: 2.5, cool: 5 };
export const OVERDRIVE = { time: 4, times: 2, cool: 7 };
export const PULSE = { time: 1, range: 28, cool: 5 };
// Cooldowns count from the button press. The owner wants them short: fights are quick.
export const DASH = { speed: 35, time: 0.152, after: 9.5, cool: 2 };        // a kill makes it ready again at once
export const SIPHON = { time: 3, share: 0.35, cool: 6, max: 100 };        // share of damage dealt that comes back as shield, up to max
export const NADE = {
  throwSpeed: 18, gravity: 18, fuse: 2.4,
  fragDamage: 165, fragRadius: 6.5, stickyRadius: 4.2, impulse: 13, impulseRadius: 6,
  smokeRadius: 3.6, smokeTime: 11, fireRadius: 2.9, fireTime: 5, fireTick: 10,
  holeRadius: 7.5, holeTime: 1.4, flashTime: 2.2, wallHp: 300, wallTime: 25, padTime: 40, padJump: 14,
  grappleRange: 32, grappleSpeed: 18, plate: 50,
};

export const TARGET = { health: 150, respawn: 1.5 };
export const LEAN = { dist: 0.65, time: 0.14, roll: 0.09 };

export const VITALS = {
  health: 100, shield: 50,
  regenDelay: 4,                          // seconds without damage before recovery starts
  healthRate: 60, shieldRate: 40,         // per second; health fills first, then shield
  respawn: 2.5,
};
export const MATCH = { killsToWin: 20, duelKills: 10, restart: 7 };

// error: aim wobble in degrees at 14 m (it grows up close, so distance doesn't make bots deadlier).
// lag: seconds they trail behind a moving target, which is what makes strafing work against them.
export const SKILL = {
  // wits: how often they use their abilities well
  easy:   { wits: 0.15, reaction: 0.7,  error: 5,   lag: 0.083, turn: 3.2, strafe: 0.3,  head: 0,    jump: 0,   recoil: 0.3,  burst: 0.35 },
  normal: { wits: 0.45, reaction: 0.45, error: 3.05, lag: 0.072, turn: 5,  strafe: 0.75, head: 0.06, jump: 0.1, recoil: 0.7,  burst: 0.45 },
  hard:   { wits: 0.9, reaction: 0.25, error: 1.45, lag: 0.03, turn: 9,  strafe: 1,    head: 0.25, jump: 0.3, recoil: 0.95, burst: 0.9 },
};
export type Skill = keyof typeof SKILL;
