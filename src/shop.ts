import { BRANCHES, GEAR, gearInfo, gunInfo, type GearId, type GunId } from './config';
import { icon } from './icons';
import { revealed } from './progress';
import { canBuy, needs, openerOf, priceOf, type Player, type State } from './sim';

type Id = GunId | GearId;
const infoOf = (id: Id) => id in GEAR ? gearInfo(id as GearId) : gunInfo(id as GunId);

/** The buy screen. Buttons are made once and only restyled, so controller focus is never lost. */
export function createShop(root: HTMLElement, onBuy: (id: Id) => void) {
  const cards: { id: Id; el: HTMLButtonElement; name: HTMLElement; state: HTMLElement; last: string }[] = [];
  let looking: Id | null = null; // the card under the mouse or controller
  const card = (id: Id, parent: HTMLElement, cls: string) => {
    const el = document.createElement('button'); el.className = cls;
    const pic = document.createElement('span'), name = document.createElement('b'), state = document.createElement('i');
    pic.innerHTML = icon(id); pic.className = 'pic';
    el.append(pic, name, state);
    el.onclick = () => onBuy(id);
    el.onmouseenter = el.onfocus = () => { looking = id; };
    el.onmouseleave = el.onblur = () => { if (looking === id) looking = null; };
    parent.append(el); cards.push({ id, el, name, state, last: '' });
  };
  const q = (s: string) => root.querySelector<HTMLElement>(s)!;
  for (const b of BRANCHES) {
    const col = document.createElement('div'), h = document.createElement('h3');
    h.textContent = b.name; col.append(h);
    b.guns.forEach((g, i) => card(g, col, i === 3 ? 'card top' : 'card'));
    q('#guns').append(col);
  }
  for (const id of Object.keys(GEAR) as GearId[]) card(id, q('#gear'), 'card');
  const text = (el: HTMLElement, t: string) => { if (el.textContent !== t) el.textContent = t; };

  const howToReveal = (id: Id) => {
    const b = infoOf(id).branch;
    return b ? `Buy the ${gunInfo(openerOf(b)).name} to find out` : 'Buy your first gun to find out';
  };
  return {
    message: '',
    howToReveal,
    /** Plays the reveal on cards that were mysteries a moment ago. */
    celebrate(before: Set<Id>) {
      let n = 0;
      for (const c of cards) if (before.has(c.id) && revealed(c.id)) {
        c.el.style.animationDelay = `${n++ * 70}ms`;
        c.el.classList.remove('new'); void c.el.offsetWidth; c.el.classList.add('new');
      }
    },
    hidden: () => new Set(cards.filter(c => !revealed(c.id)).map(c => c.id)),
    update(w: State, me: Player, closeKey: string) {
      const open = canBuy(w, me);
      text(q('#shopPoints'), w.range ? 'Free' : `${me.points} points`);
      text(q('#shopNote'), this.message || (open ? '' : 'In combat: wait 3 seconds without shooting or being hit'));
      text(q('#closeShop'), `Close (${closeKey})`);
      // one line of detail for whatever you point at keeps the cards themselves simple
      const id = looking, known = id && revealed(id), price = id ? infoOf(id as Id) : null;
      const cost = id ? (id in GEAR ? gearInfo(id as GearId).price : priceOf({ ...w, range: false } as State, id)) : 0;
      text(q('#shopName'), !id ? '' : known ? price!.name : '???');
      text(q('#shopCost'), !id ? '' : `${cost} points`);
      text(q('#shopInfo'), !id ? 'Point at anything to see its price and what it does.' : known ? price!.blurb : howToReveal(id));
      for (const c of cards) {
        const isGun = !(c.id in GEAR), show = revealed(c.id), need = needs(w, me, c.id), p = priceOf(w, c.id);
        const owned = isGun && me.owned.includes(c.id as GunId), held = isGun && me.slots.includes(c.id as GunId);
        const count = me.gear.filter(g => g?.id === c.id).length, worn = c.id === 'plate' && me.plate;
        const label = !show ? '' : held ? 'Carrying' : owned ? 'Owned' : worn ? 'Wearing' : need ? 'Locked' : count ? `Have ${count}` : p ? `${p}` : 'Free';
        const cls = !show ? 'mystery' : held || worn ? 'have' : owned ? 'own' : need ? 'lock' : me.points >= p ? 'can' : 'poor';
        const key = label + cls + open;
        if (key === c.last) continue;
        c.last = key; c.name.textContent = show ? infoOf(c.id).name : '???'; c.state.textContent = label;
        c.el.dataset.s = cls; c.el.style.opacity = open ? '' : '0.6';
        c.el.setAttribute('aria-label', show ? `${infoOf(c.id).name}, ${label}` : 'Not discovered yet');
      }
    },
  };
}
