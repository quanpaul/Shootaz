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

export const GUN = {
  name: 'VX-9 Rifle',
  mag: 30, interval: 0.08, reload: 1.6,
  body: 22, head: 38,
  adsTime: 0.18, sprintToFire: 0.12,
  hipSpread: 1.8, moveSpread: 1.2, airSpread: 2.0, adsSpread: 0.05,
  kickPitch: 0.46, adsKickScale: 0.75,
  // Horizontal kick per shot. A fixed pattern, so it can be learned.
  yawPattern: [0, 0.05, 0.08, 0.1, 0.14, 0.18, 0.12, 0, -0.14, -0.22, -0.26, -0.2, -0.1, 0.06, 0.18, 0.26, 0.22, 0.12, -0.08, -0.2, -0.24, -0.14, 0.04, 0.18, 0.24, 0.16, -0.04, -0.18, -0.2, -0.1],
  recover: 9,
};

export const TARGET = { health: 150, respawn: 1.5 };
export const LEAN = { dist: 0.65, time: 0.14, roll: 0.09 };

export const VITALS = {
  health: 100, shield: 50,
  regenDelay: 4,                          // seconds without damage before recovery starts
  healthRate: 60, shieldRate: 40,         // per second; health fills first, then shield
  respawn: 2.5,
};
export const MATCH = { killsToWin: 20, restart: 7 };

export const SKILL = {
  easy:   { reaction: 0.6,  error: 5.5, turn: 3.2, strafe: 0.3,  head: 0,    jump: 0,   recoil: 0.3,  burst: 0.35 },
  normal: { reaction: 0.34, error: 2.8, turn: 6,   strafe: 0.75, head: 0.12, jump: 0.1, recoil: 0.7,  burst: 0.6,  shield: 75 },
  hard:   { reaction: 0.2,  error: 1.3, turn: 11,  strafe: 1,    head: 0.3,  jump: 0.3, recoil: 0.95, burst: 1.1,  shield: 95 },
};
export type Skill = keyof typeof SKILL;
