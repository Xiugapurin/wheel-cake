// Recorded samples (see public/assets/ASSETS.md) played through WebAudio.
const BASE = import.meta.env.BASE_URL + 'assets/audio/';
const FADE_IN = Float32Array.from({ length: 32 }, (_, i) => Math.sin((i / 31) * Math.PI / 2));
const FADE_OUT = Float32Array.from({ length: 32 }, (_, i) => Math.cos((i / 31) * Math.PI / 2));

// Heard all the time, whatever the player does; everything else is an effect.
const BACKGROUND = ['market', 'burner'];
const KEY = 'wheel-cake:volume';

const OOZE_HALF = 2;               // ml/s of filling at which the ooze is at half level
const OOZE_SECONDS = 2, OOZE_FADE = 0.6;  // how long a cut cake is heard running, fade included

// How each spice rattles: pitch (Hz), how narrow, separate grains heard, level.
const SHAKE = { chili: [5600, 0.7, 1, 0.13], pepper: [4300, 1.1, 4, 0.16], sesame: [3100, 1.8, 6, 0.2], cilantro: [2400, 0.8, 2, 0.12] };

// Loops a recording by overlapping successive plays with equal-power fades, so the
// seam never depends on the file's own start/end or on encoder padding.
class Loop {
  constructor(ctx, buffer, out) {
    this.ctx = ctx; this.buffer = buffer;
    this.gain = ctx.createGain(); this.gain.gain.value = 0;
    this.gain.connect(out);
    this.x = Math.min(1.2, buffer.duration * 0.2);
    this.next = ctx.currentTime + 0.05;
    this._tick = this._tick.bind(this);
    this._tick();
  }
  _tick() {
    const { ctx, buffer, x } = this;
    while (this.next < ctx.currentTime + 1.5) {
      const t = Math.max(this.next, ctx.currentTime + 0.01), end = t + buffer.duration;
      const src = ctx.createBufferSource(); src.buffer = buffer;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.setValueCurveAtTime(FADE_IN, t, x);
      g.gain.setValueCurveAtTime(FADE_OUT, end - x, x);
      src.connect(g); g.connect(this.gain);
      src.start(t); src.stop(end + 0.05);
      this.next = end - x;
    }
    this.timer = setTimeout(this._tick, 500);
  }
  set(level, tc = 0.2) { this.gain.gain.setTargetAtTime(level, this.ctx.currentTime, tc); }
}

export class Sound {
  constructor() {
    this.ctx = null; this.enabled = true;
    this.sizzleLevel = 0; this.pourLevel = 0; this.oozeFlow = 0; this.oozeFrom = null;
    this.raw = { loops: {}, shots: {} };
    this.loops = {}; this.shots = {}; this.last = {};
    this.stats = { files: 0, decoded: 0, failed: [], played: {}, cut: null };
    this.volume = { background: 1, effects: 1 };   // of a slider, 0 to 1
    try { for (const [name, v] of Object.entries(JSON.parse(localStorage.getItem(KEY)))) if (name in this.volume && v >= 0 && v <= 1) this.volume[name] = v; } catch { /* as loud as ever */ }
    this.ready = this._fetchAll();
  }

  async _fetchAll() {
    let manifest;
    try { manifest = await (await fetch(BASE + 'manifest.json')).json(); } catch { return; }
    const get = async (file) => {
      this.stats.files++;
      const r = await fetch(BASE + file);
      if (!r.ok) throw new Error(file);
      return r.arrayBuffer();
    };
    const jobs = [];
    for (const [name, file] of Object.entries(manifest.loops ?? {})) {
      jobs.push(get(file).then((b) => { this.raw.loops[name] = b; }, () => this.stats.failed.push(file)));
    }
    for (const [name, files] of Object.entries(manifest.shots ?? {})) {
      this.raw.shots[name] = [];
      files.forEach((file, i) => jobs.push(get(file).then((b) => { this.raw.shots[name][i] = b; }, () => this.stats.failed.push(file))));
    }
    await Promise.all(jobs);
  }

  // Must be called from a user gesture; browsers keep audio suspended until then.
  async start() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    // `master` carries every effect, `background` what never stops; muting closes `out`, behind both.
    this.out = ctx.createGain(); this.out.gain.value = this.enabled ? 1 : 0;
    this.out.connect(ctx.destination);
    for (const [bus, name] of [['master', 'effects'], ['background', 'background']]) { this[bus] = ctx.createGain(); this[bus].gain.value = this._gain(name); this[bus].connect(this.out); }
    await this.ready;
    const decode = async (buf, label) => {
      try { const b = await ctx.decodeAudioData(buf.slice(0)); this.stats.decoded++; return b; }
      catch { this.stats.failed.push(label); return null; }
    };
    for (const [name, buf] of Object.entries(this.raw.loops)) {
      const b = await decode(buf, name);
      if (b) this.loops[name] = new Loop(ctx, b, BACKGROUND.includes(name) ? this.background : this.master);
    }
    for (const [name, list] of Object.entries(this.raw.shots)) {
      this.shots[name] = (await Promise.all(list.filter(Boolean).map((buf, i) => decode(buf, `${name}-${i + 1}`)))).filter(Boolean);
    }
    this.loops.burner?.set(0.22, 1.5);
    this.loops.market?.set(0.4, 2.5);
  }

  pause() { this.ctx?.suspend(); }
  setEnabled(on) { this.enabled = on; if (this.out) this.out.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.05); }
  // Squared, half way along a slider sounds about half as loud.
  _gain(name) { return this.volume[name] ** 2; }
  setVolume(name, v) {
    this.volume[name] = v;
    const bus = name === 'effects' ? this.master : this.background;
    bus?.gain.setTargetAtTime(this._gain(name), this.ctx.currentTime, 0.03);
    try { localStorage.setItem(KEY, JSON.stringify(this.volume)); } catch { /* until the page is left */ }
  }

  update() {
    if (!this.ctx) return;
    this.loops.sizzle?.set(Math.min(1, this.sizzleLevel) * 0.55, 0.3);
    this.loops.pour?.set(this.pourLevel * 0.35, 0.06);
    // On the audio clock: game time runs slow when frames are slow.
    const now = this.ctx.currentTime;
    this.oozeFrom = this.oozeFlow > 0 ? this.oozeFrom ?? now : null;
    const left = Math.min(1, Math.max(0, (OOZE_SECONDS - (now - this.oozeFrom)) / OOZE_FADE));
    this.loops.ooze?.set(this.oozeFlow / (this.oozeFlow + OOZE_HALF) * 0.7 * left * left, 0.1);
  }

  // Plays one variant, never the same one twice running, with slight pitch and level
  // variation so repeated actions do not sound stamped out.
  _shot(name, gain = 1, spread = 0.08) {
    const list = this.shots[name];
    if (!this.ctx || !list?.length) return;
    let i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === this.last[name]) i = (i + 1) % list.length;
    this.last[name] = i;
    const src = this.ctx.createBufferSource(); src.buffer = list[i];
    src.playbackRate.value = 1 + (Math.random() * 2 - 1) * spread;
    const g = this.ctx.createGain(); g.gain.value = gain * (0.85 + Math.random() * 0.3);
    src.connect(g); g.connect(this.master); src.start();
    this.stats.played[name] = (this.stats.played[name] ?? 0) + 1;
    return true;
  }

  hiss() { this._shot('hiss', 0.7); }
  brush() { this._shot('brush', 0.8); }
  plop() { this._shot('plop', 0.6); }
  tick() { this._shot('tick', 0.5, 0.12); }
  thud() { this._shot('thud', 0.8); }
  // A cut, from cutTexture(): the crust giving under the edge, then the sawing stroke. The
  // strokes are recorded in time with the blade, so pitch barely varies.
  press(tex) { if (tex.crack > 0) this._shot('crack', 0.8 * tex.crack, 0.06); }
  cut(tex) {
    const layers = [];
    if (tex.crust && this._shot(`cut-${tex.crust}`, 0.85, 0.03)) layers.push(tex.crust);
    if (tex.wet > 0 && this._shot('cut-wet', 0.6 * tex.wet, 0.03)) layers.push('wet');
    this.stats.cut = { ...tex, layers };
  }
  // One burst of filtered noise.
  _hit(at, len, level, freq, width) {
    const { ctx } = this;
    if (!this.noise) {
      this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this.noise; src.loop = true;
    f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = width;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(level, at + len * 0.2); g.gain.exponentialRampToValueAtTime(level * 0.01, at + len);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(at, Math.random() * 0.8, len); src.onended = () => g.disconnect();
  }
  // A burnt cake falling to pieces: a dry rush with bits snapping in it, thinning out.
  crumble() {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    this._hit(t, 1.5, 0.16, 900, 0.6);
    for (let i = 0; i < 46; i++) { const k = Math.random() ** 1.4; this._hit(t + k * 1.4, 0.012 + Math.random() * 0.03, (0.3 - 0.2 * k) * (0.4 + Math.random() * 0.6), 1100 + Math.random() * 3200, 1.6); }
    this.stats.played.crumble = (this.stats.played.crumble ?? 0) + 1;
  }
  // Spice thrown against the lid of its jar, made from noise so that no two shakes are alike.
  shake(kind) {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime, [freq, width, grit, gain] = SHAKE[kind], hit = (at, len, level) => this._hit(at, len, level, freq * (0.85 + Math.random() * 0.3), width);
    // A swish as it slides, then a handful of separate grains hitting the lid.
    hit(t, 0.085, gain);
    for (let i = 0; i < grit; i++) hit(t + 0.03 + Math.random() * 0.06, 0.012 + Math.random() * 0.012, gain * (0.5 + Math.random() * 0.6));
    this.stats.played.shake = (this.stats.played.shake ?? 0) + 1;
  }
  clink() { this._shot('clink', 0.5, 0.1); }
  eat() { this._shot('eat', 0.9, 0.05); }
}
