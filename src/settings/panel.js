import { toPassword, fromPassword, LENGTH } from './password.js';

const GEAR = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M10 4.9L10.3 2.1L13.7 2.1L14 4.9L15.6 5.6L17.8 3.8L20.2 6.2L18.4 8.4L19.1 10L21.9 10.3L21.9 13.7L19.1 14L18.4 15.6L20.2 17.8L17.8 20.2L15.6 18.4L14 19.1L13.7 21.9L10.3 21.9L10 19.1L8.4 18.4L6.2 20.2L3.8 17.8L5.6 15.6L4.9 14L2.1 13.7L2.1 10.3L4.9 10L5.6 8.4L3.8 6.2L6.2 3.8L8.4 5.6z"/><circle cx="12" cy="12" r="3.3"/></svg>';
const CROSS = '<kbd>Esc</kbd><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const VOLUMES = [['background', '背景音'], ['effects', '音效']];
const COPIED = 1600;                 // ms the copy button says that it worked
const make = (tag, cls, parent, text) => { const el = document.createElement(tag); if (cls) el.className = cls; if (tag === 'button') el.type = 'button'; if (text) el.textContent = text; parent?.append(el); return el; };

const WRONG = {
  letter: () => '密碼只有英文字母和數字，而且沒有 0、O、1、I，請再看一次。',
  length: (n) => `密碼要有 ${LENGTH} 個字，現在是 ${n} 個。`,
  sum: () => '密碼不對，可能有字打錯了，請再看一次。',
  version: () => '這組密碼來自較新的遊戲，請重新整理網頁後再試。',
  value: () => '這組密碼的內容不成立，不能使用。',
};

// A gear in the corner and the window behind it: the password that holds the player's progress, and
// how loud things are. Open, it owns the keyboard and the pointer as the shop does.
export class Settings {
  constructor({ game, store, parent = document.body }) {
    Object.assign(this, { game, store });
    this.found = null;               // the progress of the password that was typed, until the player says yes
    this.gear = make('button', 'round', parent); this.gear.id = 'gear';
    this.gear.setAttribute('aria-label', '設定'); this.gear.title = '設定'; this.gear.innerHTML = GEAR;
    this.gear.addEventListener('click', () => { game.sound.start(); this.show(); });

    this.el = make('div', '', document.body); this.el.id = 'settings';
    this.el.setAttribute('role', 'dialog'); this.el.setAttribute('aria-modal', 'true'); this.el.setAttribute('aria-label', '設定');
    const sheet = make('section', 'sheet', this.el), head = make('header', '', sheet), body = make('div', 'body', sheet);
    make('h2', '', head, '設定');
    const close = make('button', 'close', head); close.setAttribute('aria-label', '關閉'); close.innerHTML = CROSS;
    close.addEventListener('click', () => this.hide());
    this._progress(make('section', 'save', body)); this._sound(make('section', 'sound', body));

    // A slider let go of outside the window ends in a click out there, which is not meant for it.
    let outside = false;
    this.el.addEventListener('pointerdown', (e) => { outside = e.target === this.el; });
    this.el.addEventListener('click', (e) => { if (outside && e.target === this.el) this.hide(); });
    window.addEventListener('keydown', (e) => {
      if (!this.open) return;
      e.stopImmediatePropagation();
      if (e.key === 'Escape' && !e.repeat && !e.isComposing) { e.preventDefault(); this.hide(); }
    }, true);
    for (const type of ['pointermove', 'wheel']) window.addEventListener(type, (e) => { if (this.open) e.stopPropagation(); }, { capture: true, passive: true });
    store.on(() => { if (this.open) this._draw(); });
  }
  get open() { return this.el.classList.contains('on'); }

  _progress(box) {
    make('h3', '', box, '存檔');
    make('p', 'note', box, '這組密碼就是你現在的進度，在任何電腦或手機輸入都能接著玩。');
    const mine = make('div', 'mine', box);
    this.code = make('output', 'code', mine); this.code.setAttribute('aria-label', '目前進度的密碼');
    this.copy = make('button', 'main', mine, '複製'); this.copy.addEventListener('click', () => this._copy());

    const form = this.form = make('form', 'enter', box);
    this.field = make('input', '', form);
    Object.assign(this.field, { type: 'text', placeholder: '輸入密碼', autocomplete: 'off', spellcheck: false, enterKeyHint: 'go' });
    this.field.setAttribute('aria-label', '輸入密碼'); this.field.setAttribute('autocapitalize', 'characters'); this.field.setAttribute('autocorrect', 'off');
    make('button', '', form, '讀取').type = 'submit';
    form.addEventListener('submit', (e) => { e.preventDefault(); this._read(); });
    this.field.addEventListener('input', () => this._say(null));

    this.said = make('p', 'said', box); this.said.setAttribute('role', 'status');
    this.ask = make('div', 'ask', box);
    this.holds = make('p', 'holds', this.ask);
    make('p', '', this.ask, '套用後會蓋掉目前的進度，遊戲會重新載入，檯面上的餅不會留下。');
    const row = make('div', 'row', this.ask);
    this.yes = make('button', 'main', row, '套用'); this.yes.addEventListener('click', () => this._apply());
    make('button', '', row, '取消').addEventListener('click', () => { this.field.value = ''; this._say(null); });
  }
  _sound(box) {
    const { sound } = this.game;
    make('h3', '', box, '聲音');
    this.levels = VOLUMES.map(([name, text]) => {
      const row = make('label', 'level', box), range = make('input', '', null), shown = make('b');
      make('span', '', row, text); row.append(range, shown);
      Object.assign(range, { type: 'range', min: 0, max: 100, step: 1 }); range.dataset.id = name;
      range.addEventListener('input', () => { sound.setVolume(name, range.valueAsNumber / 100); if (range.valueAsNumber && !sound.enabled) sound.setEnabled(true); this._draw(); });
      // Something to judge the level by; the background is heard anyway.
      if (name === 'effects') range.addEventListener('change', () => sound.clink());
      return { name, range, shown };
    });
    this.muted = make('p', 'note', box, '現在是靜音，拉動音量就會打開聲音。');
  }

  show() {
    const g = this.game;
    if (this.open || g.away || g.confirm.open) return;
    g._up(); g.rig.keys.clear();
    g.away = true;
    this.field.value = ''; this._say(null); this._draw();
    this.el.classList.add('on'); document.body.classList.add('covered');
    this.el.querySelector('.body').scrollTop = 0;
  }
  hide() {
    if (!this.open) return;
    this.el.classList.remove('on'); document.body.classList.remove('covered');
    this.game.away = false;
    if (this.el.contains(document.activeElement)) document.activeElement.blur();
  }
  _draw() {
    const { sound } = this.game, code = toPassword(this.store);
    if (this.code.textContent !== code) {
      this.code.replaceChildren(...code.match(/.{4}-?/g).map((group) => make('span', '', null, group)));
      this._copied('複製');
    }
    for (const { name, range, shown } of this.levels) { const v = Math.round(sound.volume[name] * 100); range.value = v; shown.textContent = `${v}%`; range.style.setProperty('--at', `${v}%`); }
    this.muted.hidden = sound.enabled;
  }

  // ---------- the password ----------
  _copied(text) { clearTimeout(this.later); this.copy.textContent = text; if (text !== '複製') this.later = setTimeout(() => this._copied('複製'), COPIED); }
  async _copy() {
    const text = this.code.textContent;
    try { await navigator.clipboard.writeText(text); this._copied('已複製'); }
    catch {
      // Left selected, it can still be copied by hand.
      getSelection().selectAllChildren(this.code);
      this._copied('請手動複製');
    }
  }
  _say(text) {
    this.found = null; this.ask.hidden = true;
    this.said.textContent = text ?? ''; this.said.hidden = !text;
  }
  _read() {
    const found = fromPassword(this.field.value);
    if (found.wrong) { this._say(WRONG[found.wrong](found.length)); return; }
    this._say(null);
    this.found = found; this.ask.hidden = false;
    this.holds.textContent = `這組密碼有 ${found.coins.toLocaleString('en-US')} 金幣、${found.owned.length} 件商品。`;
    this.field.blur();
    this.ask.scrollIntoView({ block: 'nearest' });
  }
  // The page starts again from the new progress: what lies about on the stall may be made of goods
  // the player no longer has.
  _apply() {
    if (!this.found) return;
    if (this.store.replace(this.found)) location.reload(); else this._say('這個瀏覽器不讓遊戲存檔，沒辦法套用密碼。');
  }
}
