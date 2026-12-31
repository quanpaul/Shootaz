// What a player has discovered. Saved in this browser for now; accounts can load and save the same object later.
import { BRANCHES, GEAR, gearInfo, gunInfo, type Branch, type GearId, type GunId } from './config';

export interface Progress { v: 1; branches: Branch[]; }
const KEY = 'shootaz-progress';
export let progress: Progress = { v: 1, branches: [] };
try {
  const p = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  if (p?.v === 1 && Array.isArray(p.branches)) progress = { v: 1, branches: BRANCHES.map(b => b.id).filter(b => p.branches.includes(b)) };
} catch { /* storage unavailable */ }

export function setBranches(branches: Branch[]) {
  progress = { v: 1, branches };
  try { localStorage.setItem(KEY, JSON.stringify(progress)); } catch { /* storage unavailable */ }
}

/** The shop's "Show everything" switch. It doesn't touch what has been discovered. */
export const view = { all: false };

/** Openers are always shown. Buying one reveals its branch for good; the first one also reveals the basic equipment. */
export function revealed(id: GunId | GearId): boolean {
  if (view.all) return true;
  const branch = id in GEAR ? gearInfo(id as GearId).branch : gunInfo(id as GunId).branch;
  if (!(id in GEAR) && gunInfo(id as GunId).tier <= 1) return true;
  return branch ? progress.branches.includes(branch) : progress.branches.length > 0;
}
/** Call when a gun is bought in a match. Returns true if it revealed something new. */
export function discover(id: GunId | GearId): boolean {
  if (id in GEAR) return false;
  const g = gunInfo(id as GunId);
  if (g.tier !== 1 || progress.branches.includes(g.branch!)) return false;
  setBranches([...progress.branches, g.branch!]);
  return true;
}
