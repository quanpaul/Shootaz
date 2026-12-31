// Small shop pictures. Guns are the real model seen from the side; blacked out, they become the mystery silhouettes.
import { GEAR, type FightId, type GearId, type GunId, type MoveId } from './config';
import { gunParts } from './models';

// the dark gun greys are lifted here, or they would vanish on a dark card
const hex = (c: number) => '#' + (c === 0x2b2f36 ? 0x667184 : c === 0x4a515c ? 0x98a3b3 : c === 0x8d97a5 ? 0xc3ccd8 : c).toString(16).padStart(6, '0');
function gunIcon(id: GunId) {
  // drop the tiny sight frame, and draw far parts first
  const parts = gunParts(id).filter(p => p[0] > 0.01 && p[1] > 0.01).sort((a, b) => a[4] - b[4]);
  const x0 = Math.min(...parts.map(p => p[6] - p[2] / 2)), x1 = Math.max(...parts.map(p => p[6] + p[2] / 2));
  const y0 = Math.min(...parts.map(p => p[5] - p[1] / 2)), y1 = Math.max(...parts.map(p => p[5] + p[1] / 2));
  // every gun is drawn to one scale, so a pistol looks small next to a sniper
  const W = 1.16, H = 0.31, ox = (W - (x1 - x0)) / 2 - x0, oy = (H + (y1 - y0)) / 2 + y0;
  return `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true">${parts.map(([, h, l, c, , y, z]) => `<rect x="${(z - l / 2 + ox).toFixed(3)}" y="${(oy - y - h / 2).toFixed(3)}" width="${l}" height="${h}" fill="${hex(c)}"/>`).join('')}</svg>`;
}
const GEAR_ART: Record<GearId, string> = {
  frag: '<circle cx="20" cy="24" r="11" fill="#5d7a4c"/><path d="M15 6h10v8H15z" fill="#8d97a5"/><path d="M25 7l8 5-3 9-3-1 2-6-5-3z" fill="#8d97a5"/>',
  flash: '<path d="M13 10h14v24H13z" fill="#d9dee6"/><path d="M15 4h10v6H15z" fill="#8d97a5"/><path d="M13 16h14v3H13zM13 25h14v3H13z" fill="#4a515c"/>',
  smoke: '<path d="M12 10h16v25H12z" fill="#7d8a99"/><path d="M15 4h10v6H15z" fill="#4a515c"/><path d="M12 19h16v7H12z" fill="#c8cdd4"/>',
  plate: '<path d="M8 7l7-3h10l7 3v17L20 36 8 24z" fill="#4fc8ff"/><path d="M13 11h14v11l-7 7-7-7z" fill="#2b7fa8"/>',
  knife: '<path d="M20 2l6 8v14H14V10z" fill="#d9dee6"/><path d="M11 24h18v3H11z" fill="#4a515c"/><path d="M17 27h6v11h-6z" fill="#8a5a34"/>',
  grapple: '<path d="M18 14h4v24h-4z" fill="#8d97a5"/><path d="M20 3c9 0 14 6 14 14l-5-3c-1-4-4-6-9-6s-8 2-9 6l-5 3C6 9 11 3 20 3z" fill="#d8453c"/>',
  impulse: '<circle cx="20" cy="20" r="9" fill="#4fd0ff"/><path d="M20 2l4 6h-8zM20 38l4-6h-8zM2 20l6-4v8zM38 20l-6-4v8z" fill="#4fd0ff"/>',
  wall: '<path d="M4 8h32v24H4z" fill="#3fa7c9"/><path d="M4 15h32v2H4zM4 23h32v2H4zM14 8h2v7h-2zM25 17h2v6h-2zM12 25h2v7h-2z" fill="#22697f"/>',
  decoy: '<path d="M14 3h12v11H14z" fill="#ffc933"/><path d="M9 16h22v21H9z" fill="#e07a2f"/><path d="M28 21h10v4H28z" fill="#4a515c"/>',
  molotov: '<path d="M12 18h16v19H12z" fill="#8a5a34"/><path d="M17 10h6v8h-6z" fill="#8a5a34"/><path d="M20 0c5 4 4 7 3 10h-6c-1-3 0-6 3-10z" fill="#ff8a2a"/>',
  hole: '<circle cx="20" cy="20" r="10" fill="#7a3fc0"/><path d="M2 24c8 10 28 8 36-8-6 10-24 16-36 8z" fill="#b080ff"/>',
  swap: '<path d="M4 13h20V6l12 10-12 10v-7H4z" fill="#c070ff" transform="translate(0 -4)"/><path d="M36 27H16v-7L4 30l12 10v-7h20z" fill="#8b4fd6" transform="translate(0 -2)"/>',
  pad: '<path d="M4 28h32v7H4z" fill="#4a515c"/><path d="M8 24h24v4H8z" fill="#5ee08a"/><path d="M20 4l9 9h-5v7h-8v-7h-5z" fill="#5ee08a"/>',
};
const ABILITY_ART: Record<MoveId | FightId, string> = {
  dash: '<path d="M22 6l14 14-14 14v-9H12V15h10z" fill="#bfe6ff"/><path d="M2 13h7v4H2zM4 23h5v4H4z" fill="#7fb4d8"/>',
  double: '<path d="M20 3l11 11h-6v6h-10v-6H9z" fill="#ffe27a"/><path d="M20 20l11 11h-6v6h-10v-6H9z" fill="#d9a93a"/>',
  dart: '<path d="M4 8l14 12L4 32l5-12z" fill="#d9a93a"/><path d="M18 8l18 12-18 12 5-12z" fill="#ffe27a"/>',
  siphon: '<path d="M20 3c7 9 11 14 11 21a11 11 0 01-22 0c0-7 4-12 11-21z" fill="#2fe08a"/><path d="M18 17h4v5h5v4h-5v5h-4v-5h-5v-4h5z" fill="#0f5c38"/>',
  overdrive: '<path d="M23 2L8 23h10l-3 15 17-22H21z" fill="#ffa23a"/>',
  pulse: '<circle cx="20" cy="20" r="4" fill="#ff5c6c"/><circle cx="20" cy="20" r="10" fill="none" stroke="#ff5c6c" stroke-width="3"/><circle cx="20" cy="20" r="16.5" fill="none" stroke="#b8404c" stroke-width="2.5"/>',
};
export const abilityIcon = (id: MoveId | FightId) => `<svg viewBox="0 0 40 40" aria-hidden="true">${ABILITY_ART[id]}</svg>`;
export const icon = (id: GunId | GearId) => id in GEAR ? `<svg viewBox="0 0 40 40" aria-hidden="true">${GEAR_ART[id as GearId]}</svg>` : gunIcon(id as GunId);
