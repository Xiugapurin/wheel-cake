const TABS = [['tubs', '餡料'], ['grill', '鐵板'], ['plate', '盤子'], ['guest', '客人']];
const SPEAKER = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5v5h3.5L12 18.5v-13L7.500 9.500z"/><path class="wave" d="M15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a7.800 7.800 0 0 1 0 11"/><path class="cross" d="M16 9.500l5 5M21 9.500l-5 5"/></svg>';

const make = (cls, parent, tag = 'div') => { const el = document.createElement(tag); el.className = cls; if (tag === 'button') el.type = 'button'; parent.append(el); return el; };

// The buttons over the picture on a phone. A button is { text, run, on?, off? }: lit when `on`,
// dimmed and dead when `off`.
export class Hud {
  constructor() {
    this.el = make('', document.body); this.el.id = 'hud';
    this.stage = make('stage', this.el);
    this.corner = make('corner', this.el);
    this.acts = make('acts', this.el);
    this.tabs = make('tabs', this.el);
    this.mute = make('round', this.corner, 'button');
    this.mute.innerHTML = SPEAKER;
    this.level = make('round turned', this.corner, 'button');
    this.level.textContent = '回正';
    this.go = null;
    for (const [id, text] of TABS) {
      const b = make('', this.tabs, 'button');
      b.textContent = text; b.dataset.id = id;
      b.addEventListener('click', () => this.go?.(id));
    }
    this.sig = '';
  }

  // Buttons are reused in place: one replaced between touch and release would lose its tap.
  // `called`: someone is waiting behind the 客人 tab.
  set({ acts, tab, muted, turned, called }) {
    this.runs = acts.map((a) => a.run);
    const sig = JSON.stringify([acts.map((a) => [a.text, !!a.on, !!a.off]), tab, muted, turned, called]);
    if (sig === this.sig) return;
    this.sig = sig;
    while (this.acts.children.length > acts.length) this.acts.lastChild.remove();
    while (this.acts.children.length < acts.length) {
      const i = this.acts.children.length;
      make('', this.acts, 'button').addEventListener('click', () => this.runs[i]?.());
    }
    acts.forEach((a, i) => {
      const b = this.acts.children[i];
      b.textContent = a.text; b.disabled = !!a.off;
      b.classList.toggle('on', !!a.on);
    });
    this.tabs.hidden = !tab;
    this.tabs.lastChild.classList.toggle('called', called && tab !== 'guest');
    for (const b of this.tabs.children) b.classList.toggle('on', b.dataset.id === tab);
    this.mute.classList.toggle('off', muted);
    this.mute.setAttribute('aria-label', muted ? '開聲音' : '靜音');
    this.level.hidden = !turned;
  }
}
