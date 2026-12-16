// Bottom prompt bar: the keyboard actions available right now. A prompt is
// { keys: [...key caps], text, dim? }. Mouse actions are not listed here; the cursor shows them.
export class Prompts {
  constructor(el) { this.el = el; this.sig = ''; }
  set(list) {
    const sig = JSON.stringify(list);
    if (sig === this.sig) return;
    this.sig = sig;
    this.el.innerHTML = list.map((p) => {
      if (p.gap) return '<span class="gap"></span>';
      const keys = (p.keys ?? []).map((k) => `<kbd>${k}</kbd>`).join('');
      return `<span class="p${p.dim ? ' dim' : ''}">${keys}<em>${p.text}</em></span>`;
    }).join('');
  }
}

// A single line at the top of the screen for the one thing worth saying in the current mode.
export class Badge {
  constructor(el) { this.el = el; this.text = null; }
  set(text) {
    if (text === this.text) return;
    this.text = text;
    if (text) this.el.textContent = text;
    this.el.classList.toggle('on', !!text);
  }
}

// A yes/no question over the scene. While it is open it owns the keyboard: the capture
// listener on window runs before the game's and the camera's own keydown handlers.
export class Confirm {
  constructor(el) {
    this.el = el; this.q = el.querySelector('.q'); this.onYes = null;
    el.querySelector('.ok').addEventListener('click', () => this.close(true));
    el.querySelector('.no').addEventListener('click', () => this.close(false));
    window.addEventListener('keydown', (e) => {
      if (!this.open) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.repeat) return;
      if (e.key === 'Enter') this.close(true);
      else if (e.key === 'Escape') this.close(false);
    }, true);
  }
  get open() { return this.el.classList.contains('on'); }
  ask(text, onYes) {
    this.q.textContent = text; this.onYes = onYes;
    this.el.classList.add('on');
  }
  close(yes) {
    if (!this.open) return;
    this.el.classList.remove('on');
    const f = this.onYes; this.onYes = null;
    if (yes) f?.();
  }
}
