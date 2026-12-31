import { ABILITY, BRANCHES, DART, DASH, FIGHT_IDS, gearInfo, gunInfo, MOVE_IDS, OVERDRIVE, PULSE, SIPHON, TICK, VITALS, type FightId, type GearId, type GunId, type Kit, type MoveId, type Skill } from './config';
import { using, chooseKit, buy, canBuy, clear, createPlayer, createState, emptyInput, eyeHeight, eyePos, gunId, gunOf, height, killLimit, look, needs, priceOf, step, type Ev, type State } from './sim';
import { createBot, updateBot, type Bot } from './bots';
import { createView } from './view';
import { initAudio, setVolume, sfx } from './audio';
import { HITS } from './hitsounds';
import { moveFocus, pad, pollPad } from './pad';
import { DUEL_MAPS, MAPS, MATCH_MAPS, type MapId } from './world';
import { guestFrame, guestInputs, guestTick, host, hostLobby, hostMatch, hostSend, join, leave, net, requestBuy, roster, sendKit, sendLook, type Lobby, type Roster } from './net';
import { createShop } from './shop';
import { abilityIcon } from './icons';
import { discover, progress, revealed, setBranches, view as shopView } from './progress';

const LEVELS = ['low', 'medium', 'high'] as const; // the Graphics setting
const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
const canvas = $<HTMLCanvasElement>('game');
let world: State;
let attacker = -1;       // who hurt you last, for the direction marker
let bots: Bot[] = [];
const view = createView(canvas);

const settings: Record<string, number> = { sens: 1.2, adsSens: 0.85, fov: 103, vol: 0.6, padSens: 1, assist: 1, rumble: 1, invert: 0, showAll: 0, quality: 2, look: 0, move: 0, fight: 0 };
Object.assign(settings, { hitFx: 0, soundSet: 0 });
const choices: Record<string, string> = { mode: 'match', skill: 'normal', bots: '4', map: 'courtyard', limit: '0' };
try { Object.assign(choices, JSON.parse(localStorage.getItem('shootaz-match') ?? '{}')); } catch { /* storage unavailable */ }
try { Object.assign(settings, JSON.parse(localStorage.getItem('shootaz') ?? '{}')); } catch { /* storage unavailable */ }
// the sound list changed, so an old saved pick would point at the wrong sound
if (settings.soundSet !== 3) Object.assign(settings, { hitFx: 0, soundSet: 3 });
for (const key of Object.keys(settings)) {
  const el = $<HTMLInputElement>(key); if (el?.type !== 'range') continue;
  const out = el.nextElementSibling as HTMLElement;
  el.value = String(settings[key]); out.textContent = el.value;
  el.oninput = () => {
    settings[key] = +el.value; out.textContent = el.value;
    if (key === 'vol') setVolume(settings.vol);
    save();
  };
}
const save = () => {
  try {
    localStorage.setItem('shootaz', JSON.stringify(settings));
    localStorage.setItem('shootaz-match', JSON.stringify(choices));
    localStorage.setItem('shootaz-binds', JSON.stringify(binds));
  } catch { /* ignore */ }
};
const myKit = (): Kit => [MOVE_IDS[settings.move] ?? 'dash', FIGHT_IDS[settings.fight] ?? 'siphon'];
let me = 0;                    // which player is you: 0, unless you joined someone else's game
let ownedSeen = 1;
const meNow = () => world.players[me];
let stage: 'home' | 'match' = 'home'; // home: in the menu or the lobby, with an empty map behind it
function newGame() {
  if (net.role === 'guest') return; // the host decides
  $('killfeed').textContent = '';
  const online = net.role === 'host', range = choices.mode === 'range' && !online, n = range ? 0 : +choices.bots;
  const pool = n + net.guests().length <= 1 ? DUEL_MAPS : MATCH_MAPS;
  const map = choices.map === 'random' ? pool[Math.floor(Math.random() * pool.length)] : choices.map as MapId;
  world = range ? createState() : createState(n, choices.skill as Skill, map, +choices.limit);
  if (online) world.players[0].name = myName();
  world.players[0].look = settings.look; world.players[0].kit = myKit(); world.players[0].next = myKit();
  bots = Array.from({ length: n }, (_, i) => createBot(i + 1));
  setMe(0);
  if (online && stage === 'match') hostMatch(world, { map, skill: choices.skill as Skill, limit: +choices.limit });
}
function setMe(id: number) {
  me = id; ownedSeen = 1; attacker = -1; view.setMe(id); view.setMap(world.map);
  (window as any).__game = { world, step, updateBot, bots, me, net, view };
}
for (const key of Object.keys(choices)) {
  const el = $<HTMLSelectElement>(key);
  el.value = choices[key];
  if (el.selectedIndex < 0) { el.selectedIndex = 0; choices[key] = el.value; }
  el.onchange = () => {
    choices[key] = el.value;
    // a duel map means a duel, unless you then choose otherwise
    if (key === 'map' && MAPS[el.value as MapId]?.duel) { choices.bots = net.online ? '0' : '1'; $<HTMLSelectElement>('bots').value = choices.bots; }
    save(); newGame(); tellLobby(); drawMenu();
  };
}
for (const key of ['assist', 'rumble', 'invert', 'quality']) {
  const el = $<HTMLSelectElement>(key);
  el.value = String(settings[key]);
  el.onchange = () => { settings[key] = +el.value; save(); if (key === 'quality') view.setQuality(LEVELS[settings.quality]); };
}
view.setQuality(LEVELS[settings.quality]);
const hitFx = $<HTMLSelectElement>('hitFx');
hitFx.append(...HITS.map((h, i) => new Option(h.name, String(i))));
hitFx.value = String(settings.hitFx);
hitFx.onchange = () => { settings.hitFx = +hitFx.value; save(); initAudio(settings.vol); sfx.hit(settings.hitFx); }; // preview

// ---- key bindings ----
const ACTIONS = { forward: 'Forward', back: 'Back', left: 'Left', right: 'Right', jump: 'Jump / mantle', sprint: 'Sprint', crouch: 'Crouch / slide', reload: 'Reload', leanLeft: 'Lean left (hold)', leanRight: 'Lean right (hold)', shop: 'Shop', gear1: 'Equipment 1', gear2: 'Equipment 2', dash: 'Movement ability', siphon: 'Fight ability', gun1: 'Gun 1', gun2: 'Gun 2' };
type Action = keyof typeof ACTIONS;
const DEFAULTS: Record<Action, string[]> = { forward: ['KeyW'], back: ['KeyS'], left: ['KeyA'], right: ['KeyD'], jump: ['Space'], sprint: ['ShiftLeft', 'ShiftRight'], crouch: ['KeyC', 'ControlLeft'], reload: ['KeyR'], leanLeft: ['KeyQ'], leanRight: ['KeyE'], shop: ['KeyB'], gear1: ['KeyG'], gear2: ['KeyT'], dash: ['KeyF'], siphon: ['KeyX'], gun1: ['Digit1', 'Numpad1'], gun2: ['Digit2', 'Numpad2'] };
const binds = structuredClone(DEFAULTS);
try {
  const saved = JSON.parse(localStorage.getItem('shootaz-binds') ?? '{}');
  for (const a of Object.keys(DEFAULTS) as Action[]) if (saved[a]) binds[a] = saved[a];
  // keys saved before Dash and Siphon existed: free up F and X for them
  if (saved.forward && !saved.dash) {
    for (const a of Object.keys(DEFAULTS) as Action[]) if (a !== 'dash' && a !== 'siphon' && binds[a].some(c => c === 'KeyF' || c === 'KeyX')) binds[a] = [...DEFAULTS[a]];
    binds.gun1 = [...DEFAULTS.gun1]; binds.gun2 = [...DEFAULTS.gun2];
  }
} catch { /* storage unavailable */ }
let rebinding: Action | null = null;
const keyName = (c: string) => c.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ');
function drawBinds() {
  const root = $('binds'); root.textContent = '';
  for (const a of Object.keys(ACTIONS) as Action[]) {
    const row = document.createElement('label'), b = document.createElement('button');
    row.textContent = ACTIONS[a];
    b.textContent = rebinding === a ? 'press a key…' : binds[a].map(keyName).join(' / ');
    b.onclick = e => { e.preventDefault(); rebinding = a; drawBinds(); };
    row.append(b); root.append(row);
  }
}
$('reset').onclick = () => { Object.assign(binds, structuredClone(DEFAULTS)); save(); drawBinds(); };
drawBinds();
$('full').onclick = () => {
  if (document.fullscreenElement) { document.exitFullscreen(); return; }
  document.documentElement.requestFullscreen?.().then(() => (navigator as any).keyboard?.lock?.()).catch(() => {});
};
newGame();
addEventListener('resize', view.resize);

// ---- choosing a character ----
const lookButtons = [...document.querySelectorAll<HTMLButtonElement>('.look')];
const drawLooks = () => lookButtons.forEach((b, i) => { b.setAttribute('aria-pressed', String(i === settings.look)); });
lookButtons.forEach((b, i) => {
  b.onclick = () => {
    settings.look = i; save(); drawLooks(); initAudio(settings.vol); sfx.tick();
    meNow().look = i;
    if (net.role === 'guest') sendLook(i); else if (net.role === 'host' && net.live) roster(world);
  };
});
drawLooks();

// ---- choosing abilities: the same picker sits in the menu and in the shop ----
const kitButtons: { el: HTMLButtonElement; slot: 0 | 1; i: number }[] = [];
for (const root of document.querySelectorAll<HTMLElement>('.kit')) ([MOVE_IDS, FIGHT_IDS] as (MoveId | FightId)[][]).forEach((ids, slot) => {
  const col = document.createElement('div'), head = document.createElement('h3'); head.dataset.slot = String(slot); col.append(head);
  ids.forEach((id, i) => {
    const el = document.createElement('button'), text = document.createElement('span'), name = document.createElement('b'), info = document.createElement('small');
    el.innerHTML = abilityIcon(id); name.textContent = ABILITY[id].name; el.title = ABILITY[id].blurb; info.textContent = ABILITY[id].blurb; text.append(name, info); el.append(text);
    el.onclick = () => {
      settings[slot ? 'fight' : 'move'] = i; save(); initAudio(settings.vol); sfx.tick();
      chooseKit(world, meNow(), myKit()); if (net.role === 'guest') sendKit(myKit());
      if (stage === 'home') meNow().kit = myKit();
      drawKit();
    };
    col.append(el); kitButtons.push({ el, slot: slot as 0 | 1, i });
  });
  root.append(col);
});
function drawKit() {
  for (const b of kitButtons) b.el.setAttribute('aria-pressed', String(b.i === (b.slot ? settings.fight : settings.move)));
  for (const h of document.querySelectorAll<HTMLElement>('.kit h3')) h.textContent = h.dataset.slot === '1' ? `Fight (${pad.active ? 'D-pad' : keyName(binds.siphon[0] ?? '?')})` : `Movement (${pad.active ? pad.label('r3') : keyName(binds.dash[0] ?? '?')})`;
  const waiting = stage === 'match' && meNow().kit.join() !== myKit().join();
  for (const n of document.querySelectorAll<HTMLElement>('.kitNote')) n.textContent = waiting ? 'Your new abilities start after you next respawn.' : stage === 'match' && !world.range ? 'You can switch any time. Changes start when you respawn.' : 'You can also change these whenever you die, from the shop.';
}
// ---- playing with friends ----
const nameBox = $<HTMLInputElement>('myName'), codeBox = $<HTMLInputElement>('codeIn');
try { nameBox.value = localStorage.getItem('shootaz-name') ?? ''; } catch { /* storage unavailable */ }
const myName = () => { const n = nameBox.value.trim(); return !n || n === 'You' ? 'Player' : n; };
nameBox.onchange = () => { try { localStorage.setItem('shootaz-name', nameBox.value.trim()); } catch { /* storage unavailable */ } };
const netStatus = (t: string) => { $('netStatus').textContent = t; };
const lobbyNow = (): Lobby => ({ players: [myName(), ...net.guests().map(g => g.name)], map: choices.map as MapId | 'random', limit: +choices.limit, skill: choices.skill as Skill, bots: +choices.bots });
/** Host: lets everyone in the lobby see the current settings and who is here. */
function tellLobby() { if (net.role === 'host' && stage === 'home') hostLobby(lobbyNow()); }
let lobby: Lobby | null = null; // guest: what the host last told us
const describe = (l: Lobby) => `${l.map === 'random' ? 'Random map' : MAPS[l.map].name} · first to ${l.limit || (l.players.length + l.bots <= 2 ? 10 : 20)} · ${l.bots ? `${l.bots} ${l.skill} bot${l.bots > 1 ? 's' : ''}` : 'no bots'}`;

let tab = 'play';
function showTab(t: string) {
  if (net.online && t === 'play') t = 'friends'; // in a room, the lobby takes the place of the Play tab
  tab = t;
  for (const b of document.querySelectorAll<HTMLElement>('#tabs button')) { b.classList.toggle('on', b.dataset.tab === t); b.setAttribute('aria-selected', String(b.dataset.tab === t)); }
  for (const d of document.querySelectorAll<HTMLElement>('.tab')) d.classList.toggle('on', d.id === `tab-${t}`);
}
for (const b of document.querySelectorAll<HTMLElement>('#tabs button')) b.onclick = () => showTab(b.dataset.tab!);

/** Puts the whole menu in line with where you are: home, lobby, or paused in a match. */
function drawMenu() {
  const { role } = net, inMatch = stage === 'match', guest = role === 'guest', people = net.guests();
  document.body.classList.toggle('home', !inMatch); view.showGun(inMatch);
  const play = $<HTMLButtonElement>('play');
  play.disabled = guest && !inMatch;
  play.textContent = inMatch ? (played ? 'RESUME' : 'CLICK TO PLAY') : guest ? 'WAITING FOR THE HOST TO START' : role === 'host' ? 'START MATCH' : 'PLAY';
  $('quit').style.display = inMatch ? '' : 'none';
  $('quit').textContent = role === 'host' ? 'End match' : guest ? 'Leave game' : 'Leave match';
  // match settings: on the Play tab when alone, in the lobby when hosting, hidden once a match is running
  const setup = $('setup');
  (role === 'host' ? $('lobbySetup') : $('tab-play')).append(setup);
  setup.style.display = inMatch || guest ? 'none' : '';
  $<HTMLSelectElement>('mode').closest('label')!.style.display = role === 'host' ? 'none' : '';
  $('matchInfo').textContent = inMatch ? `${world.map.name}${world.range ? '' : ` · first to ${killLimit(world)}`}. Leave the match to change the map or settings.` : '';
  document.querySelector<HTMLElement>('#tabs [data-tab=play]')!.style.display = role === 'off' ? '' : 'none';
  $('friendsTab').textContent = role === 'off' ? 'Friends' : 'Lobby';
  $('netStart').style.display = role === 'off' && !inMatch ? '' : 'none';
  $('netRoom').style.display = role === 'off' ? 'none' : '';
  $('roomCode').textContent = net.code;
  $('copyCode').style.display = role === 'host' ? '' : 'none';
  $('leaveRoom').style.display = inMatch ? 'none' : ''; // the button at the top does this during a match
  $('leaveRoom').textContent = role === 'host' ? 'Close the room' : 'Leave the room';
  const list = $('lobbyList'); list.textContent = '';
  const names = role === 'host' ? [myName(), ...people.map(g => g.name)] : inMatch ? world.players.filter(p => !p.gone).map(p => p.name) : lobby?.players ?? [];
  names.forEach((n, i) => {
    const row = document.createElement('div'), note = document.createElement('span');
    row.textContent = n; note.textContent = i === 0 ? 'Host' : ''; row.append(note); list.append(row);
  });
  if (role === 'host') netStatus(people.length ? '' : 'Send this code to a friend. They open this same game file, choose Friends, type the code and press Join.');
  else if (guest) netStatus(inMatch ? 'The match is on.' : lobby ? `Up next: ${describe(lobby)}. The host starts the match.` : '');
  else if (inMatch) netStatus('Leave this match first to play with friends.');
  showTab(tab); drawKit();
}
let played = false; // has this match been entered yet
function goHome(to = net.online ? 'friends' : 'play') {
  stage = 'home'; played = false; lobby = net.role === 'guest' ? lobby : null;
  showShop(false); if (locked()) document.exitPointerLock();
  setPlaying(false); feedT = 0; hurtT = 0;
  newGame(); tellLobby(); tab = to; drawMenu();
}
$('quit').onclick = () => { if (net.role === 'guest') leave(); goHome(); };
const netHooks = {
  status: netStatus,
  people() {
    if (!wasHost) { wasHost = true; choices.bots = '0'; $<HTMLSelectElement>('bots').value = '0'; choices.mode = 'match'; $<HTMLSelectElement>('mode').value = 'match'; newGame(); tab = 'friends'; }
    tellLobby(); drawMenu();
  },
  lobby(l: Lobby) {
    lobby = l;
    world = createState(0, l.skill, l.map === 'random' ? 'courtyard' : l.map); bots = []; setMe(0);
    if (stage === 'match' || tab === 'play') goHome('friends'); else { tab = 'friends'; drawMenu(); }
  },
  start(id: number, s: { map: MapId; skill: Skill; limit: number }, people: Roster) {
    world = createState(0, s.skill, s.map, s.limit);
    world.ghost = true; bots = [];
    world.players = [];
    for (const [i, name, look] of people) { world.players[i] = createPlayer(i, name, 0, 0); world.players[i].look = look; }
    $('killfeed').textContent = ''; stage = 'match'; played = playing; setMe(id); drawMenu();
    if (!playing) sfx.reveal(); // time to click in
  },
  event: (e: Ev) => { handleEvent(e); },
  ended(reason: string) { wasHost = false; goHome('friends'); netStatus(reason); },
};
let wasHost = false;
$('hostRoom').onclick = () => { initAudio(settings.vol); host(netHooks, () => world); };
$('joinRoom').onclick = () => { initAudio(settings.vol); if (codeBox.value.trim().length < 5) { netStatus('Type the 5-letter code from your friend.'); codeBox.focus(); return; } join(netHooks, codeBox.value, myName(), settings.look, myKit(), () => world); };
codeBox.onkeydown = e => { if (e.key === 'Enter') $('joinRoom').click(); };
$('leaveRoom').onclick = () => { leave(); wasHost = false; goHome('friends'); netStatus(''); };
$('copyCode').onclick = async () => { let ok = true; try { await navigator.clipboard.writeText(net.code); } catch { ok = false; } $('copyCode').textContent = ok ? 'Copied' : net.code; setTimeout(() => { $('copyCode').textContent = 'Copy code'; }, 1500); };
addEventListener('pagehide', () => { if (net.online) leave(); });

let playing = false, shopOpen = false;
const locked = () => document.pointerLockElement === canvas;
const keys = new Set<string>();
const mouse = [false, false, false];
const queued = new Set<Action>(); // presses that must survive until the next sim tick
let fireQ = false, swapQ = 0;
let dx = 0, dy = 0, frameDX = 0, frameDY = 0;

async function lockMouse() {
  try { await (canvas as any).requestPointerLock({ unadjustedMovement: true }); }
  catch { try { await canvas.requestPointerLock(); } catch { setPlaying(false); } }
}
function setPlaying(v: boolean) {
  playing = v;
  $('menu').style.display = v ? 'none' : 'flex';
  if (v) played = true;
  if (v) (document.activeElement as HTMLElement)?.blur();
  else { showShop(false); keys.clear(); mouse.fill(false); drawMenu(); }
}
function showShop(v: boolean) {
  if (v) drawKit();
  shopOpen = v; shop.message = '';
  $('shop').style.display = v ? 'flex' : 'none';
  mouse.fill(false); fireQ = false;
}
function toggleShop() {
  if (!shopOpen) {
    showShop(true);
    if (locked()) document.exitPointerLock();
    if (pad.active) $('guns').querySelector<HTMLElement>('.card')!.focus();
  } else {
    showShop(false);
    (document.activeElement as HTMLElement)?.blur();
    if (!pad.active) lockMouse();
  }
}
const shop = createShop($('shop'), (id: GunId | GearId) => {
  // mysteries can't be bought blind, and the target range only stocks what you have already found
  const say = () => {
    if (shop.hidden().has(id)) return shop.howToReveal(id) + (world.range ? ' in a match' : '');
    if (net.role !== 'guest') return buy(world, meNow(), id);
    // a guest checks on a copy for an instant answer, and the host makes it real
    const no = buy({ ...world, events: [] }, structuredClone(meNow()), id);
    if (!no) requestBuy(id);
    return no;
  };
  const why = say();
  shop.message = why; why ? sfx.deny() : sfx.buy();
  if (why) setTimeout(() => { if (shop.message === why) shop.message = ''; }, 1600);
});
// a newly owned gun may reveal its branch
function checkDiscoveries() {
  const owned = meNow().owned;
  if (owned.length === ownedSeen) return;
  ownedSeen = owned.length;
  if (world.range) return;
  const before = shop.hidden();
  if (owned.map(discover).some(Boolean)) { if (before.size) { sfx.reveal(); shop.celebrate(before); } drawProgress(); }
}
$('closeShop').onclick = toggleShop;
function drawProgress() { $('found').textContent = `${progress.branches.length} of ${BRANCHES.length} branches discovered`; }
const showAll = $<HTMLInputElement>('showAll');
shopView.all = showAll.checked = !!settings.showAll;
showAll.onchange = () => { shopView.all = showAll.checked; settings.showAll = +showAll.checked; save(); };
$('hideAll').onclick = () => { setBranches([]); drawProgress(); };
drawProgress();

$('play').onclick = () => {
  initAudio(settings.vol);
  rebinding = null; drawBinds();
  if (stage === 'home') { stage = 'match'; played = false; newGame(); drawMenu(); }
  // a controller doesn't need the mouse captured
  if (pad.active) setPlaying(true); else lockMouse();
};
document.addEventListener('pointerlockchange', () => {
  if (locked()) setPlaying(true);
  else if (!shopOpen && !pad.active) setPlaying(false);
});
// browsers only allow sound after a click or key press
for (const n of ['pointerdown', 'keydown']) addEventListener(n, () => initAudio(settings.vol), { capture: true });
addEventListener('mousemove', e => { if (locked()) { dx += e.movementX; dy += e.movementY; pad.active = false; } });
addEventListener('mousedown', e => {
  pad.active = false;
  if (!playing || shopOpen) return;
  if (!locked()) { lockMouse(); return; }
  mouse[e.button] = true; if (e.button === 0) fireQ = true; e.preventDefault();
});
addEventListener('mouseup', e => { mouse[e.button] = false; });
addEventListener('wheel', () => { if (playing && !shopOpen) swapQ = 3; }, { passive: true });
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => {
  if (rebinding) {
    e.preventDefault();
    if (e.code !== 'Escape') {
      for (const a of Object.keys(binds) as Action[]) binds[a] = binds[a].filter(c => c !== e.code);
      binds[rebinding] = [e.code];
      save();
    }
    rebinding = null; drawBinds(); return;
  }
  if (!playing) return;
  pad.active = false;
  if (!shopOpen) e.preventDefault();
  if (e.repeat) return;
  if (binds.shop.includes(e.code) || (shopOpen && e.code === 'Escape')) { e.preventDefault(); toggleShop(); return; }
  if (e.code === 'Escape' && !locked()) { setPlaying(false); return; }
  keys.add(e.code);
  if (shopOpen) return;
  for (const a of Object.keys(binds) as Action[]) if (binds[a].includes(e.code)) queued.add(a);
});
addEventListener('keyup', e => { if (playing && !shopOpen) e.preventDefault(); keys.delete(e.code); });
addEventListener('beforeunload', e => { if (playing) e.preventDefault(); });

// ---- controller ----
let padSprint = false, padCrouch = false, padLean = 0, wasSliding = false, turnBoost = 0, navT = 0;
function padMenu(dt: number) {
  const root = shopOpen ? $('shop') : $('panel');
  if (shopOpen && (pad.pressed('b') || pad.pressed('view'))) { toggleShop(); return; }
  if (pad.pressed('menu')) { if (shopOpen) toggleShop(); else if (stage === 'match') $('play').click(); return; }
  if (!shopOpen && (pad.pressed('lb') || pad.pressed('rb'))) {
    const t = [...document.querySelectorAll<HTMLElement>('#tabs button')].filter(b => b.offsetParent), i = t.findIndex(b => b.dataset.tab === tab);
    showTab(t[(i + (pad.pressed('rb') ? 1 : -1) + t.length) % t.length].dataset.tab!); $('play').focus(); sfx.tick(); return;
  }
  const el = document.activeElement as HTMLElement;
  if (pad.pressed('a')) {
    if (!root.contains(el)) moveFocus(root, 0, 1);
    else if (el instanceof HTMLSelectElement) nudge(el, 1, true);
    else el.click();
    return;
  }
  const x = pad.held('right') || pad.lookX > 0.6 || pad.moveX > 0.6 ? 1 : pad.held('left') || pad.moveX < -0.6 ? -1 : 0;
  const y = x ? 0 : pad.held('down') || pad.moveY > 0.6 ? 1 : pad.held('up') || pad.moveY < -0.6 ? -1 : 0;
  if (!x && !y) { navT = 0; return; }
  if (navT > 0) { navT -= dt; return; }
  navT = navT === 0 ? 0.3 : 0.09;
  if (x && (el instanceof HTMLSelectElement || (el instanceof HTMLInputElement && el.type === 'range'))) nudge(el, x, false);
  else { moveFocus(root, x, y); sfx.tick(); }
}
function nudge(el: HTMLSelectElement | HTMLInputElement, by: number, wrapRound: boolean) {
  if (el instanceof HTMLSelectElement) {
    const n = el.options.length, i = wrapRound ? (el.selectedIndex + by + n) % n : Math.max(0, Math.min(n - 1, el.selectedIndex + by));
    if (i === el.selectedIndex) return;
    el.selectedIndex = i; el.dispatchEvent(new Event('change'));
  } else { by > 0 ? el.stepUp() : el.stepDown(); el.dispatchEvent(new Event('input')); }
}
function padGame() {
  const me = meNow();
  if (pad.pressed('menu')) { if (locked()) document.exitPointerLock(); setPlaying(false); return; }
  if (pad.pressed('view') || pad.pressed('up')) { toggleShop(); return; }
  if (pad.pressed('a')) { queued.add('jump'); padCrouch = false; }
  if (pad.pressed('x')) queued.add('reload');
  if (pad.pressed('y')) swapQ = 3;
  if (pad.pressed('rt')) fireQ = true;
  if (pad.pressed('b')) { padCrouch = !padCrouch; if (padCrouch) queued.add('crouch'); }
  if (wasSliding && !me.sliding) padCrouch = false; // stand back up after a slide
  wasSliding = me.sliding;
  // stick clicks sprint normally, and lean while aiming
  const aiming = pad.held('lt');
  if (!aiming) padLean = 0;
  if (pad.pressed('l3')) { if (aiming) padLean = padLean === -1 ? 0 : -1; else { padSprint = true; padCrouch = false; } }
  if (pad.pressed('r3')) { if (aiming) padLean = padLean === 1 ? 0 : 1; else queued.add('dash'); }
  if (pad.pressed('down') || pad.pressed('left') || pad.pressed('right')) queued.add('siphon');
  if (pad.moveY > -0.4) padSprint = false;
}

// Aim help for sticks only: the view slows near an enemy and follows a little of their movement.
let assistOn: object | null = null, lastYaw = 0, lastPitch = 0, pullYaw = 0, pullPitch = 0;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
function padLook(dt: number) {
  const me = meNow(), g = gunOf(me);
  const mag = Math.min(1, Math.hypot(pad.lookX, pad.lookY)), curve = mag ? Math.pow(mag, 1.8) / mag : 0;
  turnBoost = Math.abs(pad.lookX) > 0.95 ? Math.min(1, turnBoost + dt * 4) : 0;
  const zoom = 1 - me.ads * (1 - (1 - g.zoom) * settings.adsSens * 0.8);
  let slow = 1;
  let best: { x: number; y: number; z: number } | null = null, bestOff = 0.09, by = 0, bp = 0;
  if (settings.assist && me.dead <= 0) {
    const e = eyePos(me);
    const consider = (b: { x: number; y: number; z: number; dead: number }, h: number) => {
      if (b.dead > 0) return;
      const vx = b.x - e[0], vy = b.y + h - e[1], vz = b.z - e[2], d = Math.hypot(vx, vz);
      if (d > 45 || d < 0.5) return;
      const yaw = Math.atan2(-vx, -vz), pitch = Math.atan2(vy, d);
      const off = Math.max(0, Math.hypot(wrap(yaw - me.yaw - me.recoilYaw), pitch - me.pitch - me.recoilPitch) - 0.35 / d);
      if (off < bestOff && clear(e, [b.x, b.y + h, b.z], world.zones)) { best = b; bestOff = off; by = yaw; bp = pitch; }
    };
    for (const p of world.players) if (p !== me && !p.gone) consider(p, height(p) * 0.62);
    for (const p of world.decoys) if (p.decoyOf !== me.id) consider(p, 1.1);
    for (const t of world.targets) consider(t, 1.1);
    if (best) {
      slow = 1 - 0.5 * (1 - bestOff / 0.09);
      if (best === assistOn && (mag > 0.05 || Math.hypot(pad.moveX, pad.moveY) > 0.1)) { pullYaw += wrap(by - lastYaw) * 0.45; pullPitch += (bp - lastPitch) * 0.3; }
      lastYaw = by; lastPitch = bp;
    }
  }
  assistOn = best;
  const ease = 1 - Math.exp(-30 * dt), py = pullYaw * ease, pp = pullPitch * ease;
  pullYaw -= py; pullPitch -= pp;
  const rate = settings.padSens * zoom * slow * dt;
  look(me, -pad.lookX * curve * 4.2 * (1 + turnBoost * 0.45 * (1 - me.ads)) * rate + py, (settings.invert ? 1 : -1) * pad.lookY * curve * 2.7 * rate + pp);
  frameDX += pad.lookX * 9; frameDY += pad.lookY * 6; // gun sway
}
const rumble = (strong: number, weak: number, ms: number) => { if (settings.rumble) pad.rumble(strong, weak, ms); };
/** Name of the key or controller button for an action, whichever is in use. */
const PAD_KEYS = { shop: 'view', gear1: 'lb', gear2: 'rb' } as const;
const label = (a: keyof typeof PAD_KEYS) => pad.active ? pad.label(PAD_KEYS[a]) : keyName(binds[a][0] ?? '?');

const input = emptyInput();
const held = (a: Action) => binds[a].some(c => keys.has(c));
function readInput() {
  if (!playing) { Object.assign(input, emptyInput()); return; } // online, the match carries on behind the menu
  const p = pad.active, quiet = shopOpen; // while shopping you can walk, but not fight
  input.forward = +held('forward') - +held('back') || (p && !quiet ? -pad.moveY : 0);
  input.right = +held('right') - +held('left') || (p && !quiet ? pad.moveX : 0);
  input.sprint = held('sprint') || (p && padSprint);
  input.crouch = held('crouch') || (p && padCrouch);
  input.crouchPressed = queued.has('crouch'); input.jumpPressed = queued.has('jump');
  input.reloadPressed = queued.has('reload');
  input.fire = !quiet && (mouse[0] || fireQ || (p && pad.held('rt')));
  input.ads = !quiet && (mouse[2] || (p && pad.held('lt')));
  input.lean = +held('leanRight') - +held('leanLeft') || (p ? padLean : 0);
  input.swap = queued.has('gun1') ? 1 : queued.has('gun2') ? 2 : swapQ;
  input.ability1 = !quiet && queued.has('dash'); input.ability2 = !quiet && queued.has('siphon');
  input.gear1 = !quiet && (held('gear1') || queued.has('gear1') || (p && pad.held('lb')));
  input.gear2 = !quiet && (held('gear2') || queued.has('gear2') || (p && pad.held('rb')));
  input.shopping = shopOpen;
}

const gearNames = Object.fromEntries((['frag', 'flash', 'smoke', 'plate', 'knife', 'grapple', 'impulse', 'wall', 'decoy', 'molotov', 'hole', 'swap', 'pad'] as GearId[]).map(g => [g, gearInfo(g).name])) as Record<GearId, string>;
let hitN = 0, headN = 0; // hits landed this tick, so a shotgun blast makes one sound
let hitT = 0, feedT = 0, hurtT = 0, stepDist = 0;
const feed = (text: string, time = 1) => { feedT = time; $('feed').textContent = text; };
function addKill(by: number, victim: number, head: boolean, cause: GunId | GearId) {
  const row = document.createElement('div'), called = (i: number) => i === me ? 'You' : world.players[i]?.name ?? '';
  const how = cause in gearNames ? gearNames[cause as GearId] : gunInfo(cause as GunId).name;
  row.textContent = by === victim ? `${called(by)}  ▸  own ${how}` : `${called(by)}  ${head ? '⌖ ' : ''}${how} ▸  ${called(victim)}`;
  if (by === me || victim === me) row.className = 'me';
  const list = $('killfeed');
  list.append(row);
  while (list.children.length > 5) list.firstChild!.remove();
  setTimeout(() => row.remove(), 6000);
}
function handleEvent(e: Ev) {
  const me = meNow(), who = world.players[e.p], mine = e.p === me.id;
  if (!who) return;
  const far = (at: number[]) => Math.hypot(at[0] - me.x, at[1] - me.y, at[2] - me.z);
  if (e.type === 'shot') {
    if (mine && !e.echo) {
      sfx.shot(e.gun); view.shot(e.segs, e.gun, me.ads, true, null);
      const k = Math.min(1, 0.15 + gunInfo(e.gun).kick * 0.25);
      rumble(k, k * 0.7, 45 + k * 60);
    } else {
      const from: [number, number, number] = e.echo ? e.segs[0].from! : [who.x - Math.sin(who.yaw) * 0.7, who.y + eyeHeight(who) - 0.3, who.z - Math.cos(who.yaw) * 0.7];
      sfx.enemyShot(e.gun, far(from));
      view.shot(e.segs, e.gun, 0, false, from);
    }
  } else if (e.type === 'hurt') {
    if (e.victim === me.id) { hurtT = 0.5; attacker = mine ? -1 : e.p; sfx.hurt(e.shielded); rumble(0.5, 0.6, 90); }
    else if (mine) { hitN++; if (e.head) headN++; if (e.drained) { sfx.drain(); const v = world.players[e.victim]; if (v) view.strand([v.x, v.y + 1.1, v.z], [me.x, me.y + 1.1, me.z]); } $('hitm').style.color = e.drained && !e.head ? '#4dffa0' : e.head ? '#ffd257' : e.shielded ? '#6fd8ff' : '#fff'; }
    if (e.drained && !mine && e.victim !== me.id) { const v = world.players[e.victim]; view.strand([v.x, v.y + 1.1, v.z], [who.x, who.y + 1.1, who.z]); }
    if ((e.victim >= 0 && e.victim !== me.id) || e.decoy >= 0) view.flashActor(e.decoy >= 0 ? e.decoy : e.victim, e.shielded);
  } else if (e.type === 'boom') {
    const d = far(e.at);
    view.boom(e.kind, e.at); sfx.boom(e.kind, d);
    if (d < 9 && e.kind !== 'smoke') rumble(1 - d / 10, 0.5, 180);
  } else if (e.type === 'kill') {
    if (e.victim >= 0) addKill(e.p, e.victim, e.head, e.with);
    if (mine && e.victim !== me.id) {
      hitT = 0.25; $('hitm').style.color = '#ff4b3e'; if (me.kit[0] === 'dash') sfx.dashReady();
      feed((e.head ? 'HEADSHOT' : 'DOWN') + (e.victim >= 0 ? `  ${world.players[e.victim].name}  +${e.points}` : ''));
    } else if (e.victim === me.id) feed(mine ? 'That one was on you' : `${who.name} took you down`, 2.4);
  } else if (e.type === 'shieldBreak') { if (mine || e.victim === me.id) sfx.shieldBreak(); }
  else if (e.type === 'dash' || e.type === 'dart' || e.type === 'double' || e.type === 'walljump' || e.type === 'siphon' || e.type === 'overdrive' || e.type === 'pulse') {
    const d = far([who.x, who.y, who.z]);
    if (e.type === 'double') view.trick(who, 'double', [0, 0]);
    if (e.type === 'walljump') { view.trick(who, 'walljump', e.n); if (mine) rumble(0.5, 0.3, 70); }
    if (e.type === 'pulse') { view.pulse(who); if (!mine && d < PULSE.range && me.dead <= 0) feed(`Pulsed! ${who.name} can see you`, 1.4); }
    if (mine || d < (e.type === 'pulse' ? PULSE.range : 14)) sfx[e.type]();
  }
  else if (mine) {
    if (e.type === 'land') { sfx.land(e.speed); view.land(e.speed); }
    else if (e.type === 'spawn') { hurtT = 0; drawKit(); padCrouch = padSprint = false; }
    else if (e.type === 'reload') sfx.reload(using(me, 'overdrive') ? OVERDRIVE.times : 1);
    else if (e.type !== 'win') sfx[e.type]();
  }
}
function hitSounds() {
  if (!hitN) return;
  hitT = Math.max(hitT, 0.12);
  headN * 2 >= hitN ? sfx.head() : sfx.hit(settings.hitFx);
  hitN = headN = 0;
}

const graph = $<HTMLCanvasElement>('graph').getContext('2d')!;
let shownRate = 0;
const times = new Float32Array(180);
let ti = 0, hudT = 0, workMs = 0; // workMs: time our own code takes per frame
function perf(ms: number) {
  times[ti++ % times.length] = ms;
  if ((hudT += ms) < 250) return;
  hudT = 0;
  const sorted = Array.from(times).filter(t => t > 0).sort((a, b) => a - b);
  const avg = sorted.reduce((a, b) => a + b, 0) / sorted.length;
  shownRate = Math.round(1000 / avg);
  const worst = sorted[Math.floor(sorted.length * 0.99)];
  // what the browser shows is limited by the screen, so also say how much of each frame is really used
  const busy = Math.max(workMs, view.gpu());
  $('fps').textContent = `${Math.round(1000 / avg)} FPS shown · worst ${worst.toFixed(1)} ms · using ${busy.toFixed(1)} of ${avg.toFixed(1)} ms · ${view.info.render.calls} draws`;
  graph.clearRect(0, 0, 180, 40);
  for (let i = 0; i < 180; i++) {
    const t = times[(ti + i) % 180];
    graph.fillStyle = t > avg * 1.5 + 1 ? '#ff5548' : '#5ee08a'; // red means a stutter compared with the frames around it
    graph.fillRect(i, 40 - Math.min(40, t * 2), 1, Math.min(40, t * 2));
  }
}

const GUN_IDS = BRANCHES.flatMap(b => b.guns);
const shownOpacity: Record<string, string> = {};
function setOpacity(id: string, v: number) { const t = v.toFixed(2); if (shownOpacity[id] !== t) { shownOpacity[id] = t; $<HTMLElement>(id).style.opacity = t; } }
const abilityWas: Record<string, string> = {};
function drawAbility(id: 'dash' | 'siphon', name: string, left: number, cool: number, active: boolean, count = true) {
  const key = pad.active ? (id === 'dash' ? pad.label('r3') : 'D-pad') : keyName(binds[id][0] ?? '?');
  const state = active ? 'on' : left > 0 ? 'wait' : 'ready', fill = Math.round(100 * (1 - left / cool)), was = state + fill + key + name;
  if (abilityWas[id] === was) return;
  abilityWas[id] = was;
  const el = $(id + 'Hud'); el.dataset.s = state;
  el.querySelector('b')!.textContent = key; el.querySelector('span')!.textContent = name; el.querySelector('i')!.textContent = count && left > 0 && !active ? String(Math.ceil(left)) : '';
  el.style.setProperty('--fill', fill + '%');
}
const cross = Array.from($('cross').children) as HTMLElement[];
let last = performance.now(), acc = 0, hudCache = '';
function advance(dt: number) {
  acc += dt;
  while (acc >= TICK) {
    acc -= TICK;
    const me = meNow();
    readInput();
    if (net.role === 'guest') guestTick(world, input);
    else step(world, world.players.map(p => p.id === 0 ? input : bots[p.id - 1] ? updateBot(world, bots[p.id - 1], TICK) : guestInputs(p.id)));
    queued.clear(); fireQ = false; swapQ = 0;
    if (net.role === 'host') hostSend(world);
    for (const e of world.events) handleEvent(e);
    hitSounds();
    world.events.length = 0;
    if (me.grounded && !me.sliding && me.dead <= 0) {
      stepDist += Math.min(0.09, Math.hypot(me.x - me.px, me.z - me.pz));
      if (stepDist > (me.sprinting ? 2.4 : 2)) { stepDist = 0; sfx.step(); }
    }
    // a finished match starts over once the result has been shown
    if (world.winner >= 0 && world.over <= 0 && net.role !== 'guest') { if (net.role === 'host') goHome(); else newGame(); }
    if (stage === 'home') return;
  }
}
// Browsers stop drawing hidden tabs. If the host switches tabs, this keeps the match running for everyone else.
try {
  const w = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 16)'], { type: 'text/javascript' })));
  w.onmessage = () => {
    if (!document.hidden || !net.online || stage !== 'match') return;
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
    keys.clear(); mouse.fill(false); advance(dt);
    if (net.role === 'guest') guestFrame(world, dt);
  };
} catch { /* no workers here: the match simply waits while the tab is hidden */ }
let blank = -1; // counts frames while the game is switched off for the speed test
function loop(now: number) {
  requestAnimationFrame(loop);
  if (blank >= 0) { blank++; return; }
  const began = performance.now(), ms = now - last; last = now;
  const dt = Math.min(0.1, Math.max(0, ms / 1000));
  perf(ms);

  const wasPad = pad.connected;
  pollPad();
  if (wasPad && !pad.connected && playing && !locked()) setPlaying(false); // controller unplugged or out of battery
  if (pad.active) playing && !shopOpen ? padGame() : padMenu(dt);

  // Mouse look is applied every rendered frame, not on the sim tick, for the lowest latency.
  const me = meNow();
  const zoomSens = 1 - me.ads * (1 - (1 - gunOf(me).zoom) * settings.adsSens);
  const sens = settings.sens * 0.022 * Math.PI / 180 * zoomSens;
  look(me, -dx * sens, -dy * sens);
  frameDX = dx; frameDY = dy; dx = dy = 0;
  if (pad.active && playing && !shopOpen) padLook(dt);

  if (stage === 'match') {
    if (playing || net.online) advance(dt);
    if (net.role === 'guest' && net.live) guestFrame(world, dt);
  } else meNow().yaw += dt * 0.07; // a slow look around behind the menu
  checkDiscoveries();
  const s = meNow();
  if (!playing && tab === 'loadout') lookButtons.forEach((b, i) => view.preview(b.querySelector('canvas')!, i, i === settings.look, dt));
  view.frame(world, playing || net.online ? acc / TICK : 1, dt, settings.fov, eyeHeight(s), frameDX, frameDY, input.lean < 0 && !s.sliding ? -1 : 1, net.nudge);

  hitT -= dt; feedT -= dt;
  $('hitm').style.opacity = hitT > 0 ? '1' : '0';
  $('feed').style.opacity = String(Math.max(0, Math.min(1, feedT * 3)));
  hurtT -= dt;
  $('hurt').style.opacity = String(s.dead > 0 ? 0.8 : Math.max(0, hurtT));
  const a = world.players[attacker]; // missing if a new game has fewer players
  if (a) {
    const bearing = s.yaw - Math.atan2(-(a.x - s.x), -(a.z - s.z));
    $('dir').style.opacity = String(Math.max(0, Math.min(1, hurtT * 3)));
    $('dir').style.transform = `rotate(${bearing}rad)`;
  }
  const speed = Math.hypot(s.vx, s.vz);
  const g = gunOf(s), held = gunId(s);
  const gap = 5 + (1 - s.ads) * (g.hipSpread * innerHeight / 90 + speed * 0.8 + (s.grounded ? 0 : 10) + s.recoilPitch * 120);
  const show = s.ads < 0.5 && !s.sprinting && s.dead <= 0 ? '1' : '0';
  cross.forEach((c, i) => {
    const horiz = i < 2, dir = i % 2 ? 1 : -1;
    c.style.width = horiz ? '8px' : '2px'; c.style.height = horiz ? '2px' : '8px';
    c.style.left = `${horiz ? dir * gap - 4 : -1}px`; c.style.top = `${horiz ? -1 : dir * gap - 4}px`;
    c.style.opacity = show;
  });
  $<HTMLElement>('sbar').style.width = `${100 * s.shield / Math.max(s.plate ? VITALS.shield * 2 : VITALS.shield, s.shield > VITALS.shield ? SIPHON.max : 0)}%`;
  $<HTMLElement>('hbar').style.width = `${100 * s.health / VITALS.health}%`;
  const acc100 = s.shots ? Math.round(100 * s.hits / s.shots) : 0;
  const called = (p: { id: number; name: string }) => p.id === s.id ? 'You' : p.name;
  const board = !world.range
    ? `First to ${killLimit(world)}\n` + world.players.filter(p => !p.gone).sort((a, b) => b.kills - a.kills).map(p => `${called(p)}  ${p.kills} / ${p.deaths}`).join('\n') + (net.role === 'guest' ? `\nPing ${Math.round(net.ping / 5) * 5} ms` : '')
    : `Down: ${s.kills} · Accuracy: ${acc100}%`;
  const banner = world.winner >= 0 ? (world.winner === s.id ? 'YOU WIN' : `${world.players[world.winner]?.name} WINS`) : s.dead > 0 ? `Respawning in ${Math.ceil(s.dead)}\n${label('shop')} for the shop and abilities` : '';
  // screen overlays
  const e = eyePos(s);
  const inSmoke = world.zones.some(z => z.kind === 'smoke' && z.t < 10.7 && z.t > 0.5 && Math.hypot(e[0] - z.x, e[1] - z.y, e[2] - z.z) < z.r * 0.95);
  setOpacity('smoke', inSmoke ? 0.94 : 0);
  setOpacity('blind', Math.min(1, s.blind * 1.4));
  const [moving, fighting] = s.kit, glow = { siphon: '#2fe08a', overdrive: '#ff9a2e', pulse: '#ff4b5e' }[fighting];
  if ($('siphonFx').dataset.c !== glow) { $('siphonFx').dataset.c = glow; $('siphonFx').style.color = glow; }
  setOpacity('siphonFx', s.fightT > 0 && s.dead <= 0 ? 0.38 + 0.14 * Math.sin(now / 90) : 0);
  // Double Jump has no timer: it is ready again as soon as you touch the ground or kick a wall
  if (moving === 'double') drawAbility('dash', 'Double Jump', s.grounded || s.airJump ? 0 : 1, 1, false, false);
  else drawAbility('dash', ABILITY[moving].name, s.moveCd, moving === 'dart' ? DART.cool : DASH.cool, using(s, 'dart'));
  drawAbility('siphon', ABILITY[fighting].name, s.fightCd, { siphon: SIPHON, overdrive: OVERDRIVE, pulse: PULSE }[fighting].cool, s.fightT > 0);
  setOpacity('scope', g.scope && s.ads > 0.85 && s.dead <= 0 ? 1 : 0);
  const gauge = g.heat ? s.heat : g.charge ? s.charge / g.charge : 0;
  setOpacity('gauge', gauge > 0 ? 1 : 0);
  if (gauge > 0) { $<HTMLElement>('gaugeBar').style.width = `${100 * gauge}%`; $<HTMLElement>('gaugeBar').style.background = s.locked > 0 ? '#ff4b3e' : g.heat ? '#ff9a4a' : '#7fe0ff'; }

  const other = s.slots.map((q, i) => q && s.slots[1] ? `${i + 1}  ${gunInfo(q).name}${i === s.cur ? '  ◂' : ''}` : '').join('\n').trim();
  const count = g.heat ? (s.locked > 0 ? 'HOT' : '∞') : g.special === 'disc' ? (s.discOut ? '··' : '1') : s.reloading > 0 ? '··' : String(s.ammo[s.cur]);
  // point at the shop only when there is something new to afford
  const afford = !shopOpen && !world.range && canBuy(world, s) && GUN_IDS.some(id => !s.owned.includes(id) && revealed(id) && !needs(world, s, id) && s.points >= priceOf(world, id));
  const gear = s.gear.map((q, i) => `${label(i ? 'gear2' : 'gear1')}  ${q ? gearInfo(q.id).name + (q.n > 1 ? ` ×${q.n}` : '') : '–'}`).join('\n');
  const hud = `${count}|${held}|${other}|${speed.toFixed(1)}|${board}|${banner}|${s.points}|${afford}|${gear}`;
  if (hud !== hudCache) {
    hudCache = hud;
    $('count').textContent = count;
    $('gunName').textContent = g.name + (g.mag > 1 ? ` / ${g.mag}` : '');
    $('other').textContent = other;
    $('gearHud').textContent = gear;
    $('points').textContent = world.range ? `${label('shop')}: try any gun you have found` : `${s.points} points${afford ? `  ·  ${label('shop')} to buy` : ''}`;
    $('points').className = afford ? 'hud lit' : 'hud';
    $('score').textContent = board;
    $('banner').textContent = banner;
    $('speed').textContent = `${speed.toFixed(1)} m/s`;
  }
  if (shopOpen) shop.update(world, s, label('shop'));
  workMs += (performance.now() - began - workMs) * 0.05;
}
$('speedTest').onclick = async () => {
  const button = $<HTMLButtonElement>('speedTest'), out = $('speedOut'), size = canvas, shown = shownRate;
  const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
  button.disabled = true;
  // 1. switch the game off and see how often this browser offers a frame at all
  out.textContent = 'Step 1 of 2: the game is switched off for a moment…';
  await wait(150);
  blank = 0; const t0 = performance.now(); await wait(1500);
  const offered = Math.round(blank / (performance.now() - t0) * 1000); blank = -1; last = performance.now();
  // 2. draw as fast as possible, with eight people on screen, at each setting
  const results: Record<string, { average: number; slow: number }> = {};
  for (const l of [...LEVELS].reverse()) {
    out.textContent = `Step 2 of 2: drawing 8 players on ${l}. The screen will freeze for a moment…`;
    await view.setQuality(l); await wait(80);
    results[l] = view.speedTest(world, settings.fov, eyeHeight(meNow()), 1300);
  }
  const mine = results[LEVELS[settings.quality]];
  await view.setQuality(LEVELS[settings.quality]); last = performance.now(); times.fill(0);
  const fps = (r: { average: number }) => Math.round(1000 / r.average), say = (r: { average: number; slow: number }) => `${fps(r)} FPS (${r.average.toFixed(1)} ms, slowest ${r.slow.toFixed(1)} ms)`;
  let framed = true; try { framed = window.top !== window; } catch { /* inside another page */ }
  const where = framed ? 'inside another page or app' : /Electron|Claude/i.test(navigator.userAgent) ? 'inside a desktop app' : 'in a normal browser tab';
  const battery = await (navigator as any).getBattery?.().catch(() => null);
  const capped = fps(mine) > offered * 1.25;
  out.textContent = [
    capped ? `Verdict: something outside the game is holding you to ${offered} FPS. This computer could draw about ${fps(mine)}.` : `Verdict: no cap found. ${fps(mine)} FPS is what this computer can draw at this size.`,
    `With the game switched off: ${offered} FPS`, `In the menu or match: ${shown} FPS`,
    `With 8 players in view:`, `High: ${say(results.high)}`, `Medium: ${say(results.medium)}`, `Low: ${say(results.low)}`,
    `Size ${size.width} × ${size.height} · ${world.map.name} · running ${where}${battery ? ` · ${battery.charging ? 'plugged in' : `on battery, ${Math.round(battery.level * 100)}%`}` : ''}`,
  ].join('\n');
  button.disabled = false;
};
drawMenu();
requestAnimationFrame(loop);
