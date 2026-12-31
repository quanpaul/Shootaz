// Xbox and PlayStation controllers through the browser's Gamepad API.
export const PAD = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, view: 8, menu: 9, l3: 10, r3: 11, up: 12, down: 13, left: 14, right: 15 } as const;
export type PadButton = keyof typeof PAD;

const XBOX: Record<PadButton, string> = { a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT', view: 'View', menu: 'Menu', l3: 'L3', r3: 'R3', up: 'D-pad up', down: 'D-pad down', left: 'D-pad left', right: 'D-pad right' };
const PLAYSTATION: Record<PadButton, string> = { ...XBOX, a: '✕', b: '○', x: '□', y: '△', lb: 'L1', rb: 'R1', lt: 'L2', rt: 'R2', view: 'Create', menu: 'Options' };

const DEAD = 0.12;
const now = new Array<boolean>(16).fill(false), before = new Array<boolean>(16).fill(false);

export const pad = {
  connected: false, active: false, // active: the controller was the last thing touched
  playstation: false, name: '',
  moveX: 0, moveY: 0, lookX: 0, lookY: 0,
  held: (b: PadButton) => now[PAD[b]],
  pressed: (b: PadButton) => now[PAD[b]] && !before[PAD[b]],
  label: (b: PadButton) => (pad.playstation ? PLAYSTATION : XBOX)[b],
  rumble(strong: number, weak: number, ms: number) {
    if (!pad.active || !source) return;
    try { (source as any).vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak })?.catch?.(() => {}); } catch { /* no rumble on this controller */ }
  },
};
let source: Gamepad | null = null;

// Round dead zone, then rescale so movement starts from zero at its edge.
function stick(x: number, y: number): [number, number] {
  const l = Math.hypot(x, y);
  if (l < DEAD) return [0, 0];
  const k = Math.min(1, (l - DEAD) / (0.95 - DEAD)) / l;
  return [x * k, y * k];
}

/** Call once per frame. */
export function pollPad() {
  for (let i = 0; i < 16; i++) before[i] = now[i];
  source = null;
  let best = -1;
  // with several plugged in, use whichever was touched most recently
  for (const g of navigator.getGamepads?.() ?? []) if (g?.connected && g.axes.length >= 4 && g.buttons.length >= 12 && g.timestamp >= best) { best = g.timestamp; source = g; }
  pad.connected = !!source;
  if (!source) { now.fill(false); pad.moveX = pad.moveY = pad.lookX = pad.lookY = 0; pad.active = false; return; }
  pad.name = source.id;
  pad.playstation = /054c|playstation|dualshock|dualsense|^wireless controller/i.test(source.id);
  for (let i = 0; i < 16; i++) { const b = source.buttons[i]; now[i] = !!b && (b.pressed || b.value > (i === 6 || i === 7 ? 0.25 : 0.5)); }
  [pad.moveX, pad.moveY] = stick(source.axes[0], source.axes[1]);
  [pad.lookX, pad.lookY] = stick(source.axes[2], source.axes[3]);
  if (now.some((v, i) => v && !before[i]) || Math.hypot(pad.moveX, pad.moveY, pad.lookX, pad.lookY) > 0.25) pad.active = true;
}

/** Moves keyboard focus between controls in the pushed direction, so menus work with a D-pad. */
export function moveFocus(root: HTMLElement, dx: number, dy: number) {
  const all = [...root.querySelectorAll<HTMLElement>('button, select, input, summary')].filter(e => e.offsetParent && !e.closest('details:not([open]) > :not(summary)'));
  const cur = document.activeElement as HTMLElement;
  if (!all.includes(cur)) { all[0]?.focus(); return; }
  const c = cur.getBoundingClientRect(), cx = c.left + c.width / 2, cy = c.top + c.height / 2;
  let best: HTMLElement | null = null, score = Infinity;
  for (const e of all) {
    if (e === cur) continue;
    const r = e.getBoundingClientRect(), x = r.left + r.width / 2 - cx, y = r.top + r.height / 2 - cy;
    const along = x * dx + y * dy, across = Math.abs(x * dy) + Math.abs(y * dx);
    if (along < 4 || (dx && Math.abs(y) > (r.height + c.height) / 2)) continue; // sideways stays on the same row
    if (along + across * 2 < score) { score = along + across * 2; best = e; }
  }
  if (best) { best.focus(); best.scrollIntoView({ block: 'nearest' }); }
}
