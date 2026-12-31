import { BRANCHES, GEAR, gearInfo, gunInfo, type GearId, type GunId } from './config';
import { canBuy, needs, priceOf, type Player, type State } from './sim';

/** The buy screen. Buttons are made once and only restyled, so controller focus is never lost. */
export function createShop(root: HTMLElement, onBuy: (id: GunId | GearId) => void) {
  const cards: { id: GunId | GearId; el: HTMLButtonElement; state: HTMLElement; last: string }[] = [];
  const card = (id: GunId | GearId, parent: HTMLElement, cls: string) => {
    const item = id in GEAR ? gearInfo(id as GearId) : gunInfo(id as GunId);
    const el = document.createElement('button'); el.className = cls;
    const name = document.createElement('b'), blurb = document.createElement('span'), state = document.createElement('i');
    name.textContent = item.name; blurb.textContent = item.blurb;
    el.append(name, state, blurb); el.onclick = () => onBuy(id);
    parent.append(el); cards.push({ id, el, state, last: '' });
  };
  const guns = root.querySelector<HTMLElement>('#guns')!, gear = root.querySelector<HTMLElement>('#gear')!;
  for (const b of BRANCHES) {
    const col = document.createElement('div'), h = document.createElement('h3');
    h.textContent = b.name; col.append(h);
    b.guns.forEach((g, i) => card(g, col, i === 3 ? 'card top' : 'card'));
    guns.append(col);
  }
  for (const id of Object.keys(GEAR) as GearId[]) card(id, gear, 'card');
  const points = root.querySelector('#shopPoints')!, note = root.querySelector('#shopNote')!;

  return {
    message: '',
    update(w: State, me: Player, closeKey: string) {
      const open = canBuy(w, me);
      points.textContent = w.range ? 'Free' : `${me.points} points`;
      note.textContent = this.message || (open ? `${closeKey} to close` : 'In combat: wait 3 seconds without shooting or being hit');
      for (const c of cards) {
        const isGun = !(c.id in GEAR), need = needs(w, me, c.id), price = priceOf(w, c.id);
        const owned = isGun && me.owned.includes(c.id as GunId), held = isGun && me.slots.includes(c.id as GunId);
        const count = me.gear.filter(g => g?.id === c.id).length;
        const worn = c.id === 'plate' && me.plate;
        const text = held ? 'Carrying' : owned ? 'Owned' : worn ? 'Wearing' : need ? `Needs ${gunInfo(need).name}` : count ? `${price} · have ${count}` : `${price}`;
        const cls = held || worn ? 'have' : owned ? 'own' : need ? 'lock' : me.points >= price ? 'can' : 'poor';
        const key = text + cls + open;
        if (key === c.last) continue;
        c.last = key; c.state.textContent = text; c.el.dataset.s = cls; c.el.style.opacity = open ? '' : '0.6';
      }
    },
  };
}
