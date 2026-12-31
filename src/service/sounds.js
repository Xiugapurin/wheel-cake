// Small sounds made on the spot from tones and noise, played through the game's own volume.
export class ServiceSounds {
  constructor(sound) { this.sound = sound; }
  _note(freq, at, length, gain, type = 'sine') {
    const { ctx, master } = this.sound, t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.006); g.gain.exponentialRampToValueAtTime(1e-4, t + length);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + length + 0.02);
  }
  _play(name, fn) {
    const s = this.sound;
    if (!s.ctx) return;
    fn();
    s.stats.played[name] = (s.stats.played[name] ?? 0) + 1;
  }
  coin() {
    this._play('coin', () => { const k = 0.97 + Math.random() * 0.06; for (const [f, l, g] of [[3150, 0.26, 0.05], [4720, 0.17, 0.03], [7240, 0.08, 0.015]]) this._note(f * k, 0, l, g); });
  }
  rustle() {
    this._play('rustle', () => {
      const { ctx, master } = this.sound, n = Math.round(ctx.sampleRate * 0.26), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
      // Paper crackles in bursts rather than hissing evenly.
      let e = 0;
      for (let i = 0; i < n; i++) { if (Math.random() < 0.0035) e = 0.3 + Math.random() * 0.7; e *= 0.9975; d[i] = (Math.random() * 2 - 1) * e * Math.sin(Math.PI * i / n); }
      const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      src.buffer = b; f.type = 'bandpass'; f.frequency.value = 3600; f.Q.value = 0.6; g.gain.value = 0.32;
      src.connect(f); f.connect(g); g.connect(master); src.start();
    });
  }
  // Noise through a band that glides from one pitch to another.
  _sweep(from, to, length, gain, width = 1, at = 0) {
    const { ctx, master } = this.sound, t = ctx.currentTime + at, n = Math.round(ctx.sampleRate * length), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * Math.min(1, i / n * 1.15)) ** 1.4;
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = b; f.type = 'bandpass'; f.Q.value = width; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + length); g.gain.value = gain;
    src.connect(f); f.connect(g); g.connect(master); src.start(t);
  }
  _glide(from, to, length, gain, type = 'sine', at = 0) {
    const { ctx, master } = this.sound, t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + length);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.012); g.gain.exponentialRampToValueAtTime(1e-4, t + length);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + length + 0.02);
  }
  whoosh() { this._play('whoosh', () => this._sweep(500, 2100, 0.34, 0.5, 1.2)); }
  hit(how) {
    this._play(`hit-${how}`, () => {
      this._glide(190, 62, 0.16, 0.22);
      if (how === 'wet' || how === 'sticky') { this._sweep(1500, 260, 0.26, 0.85, 0.9); this._sweep(2600, 700, 0.16, 0.4, 1.4, 0.05); }
      if (how === 'sticky') this._glide(120, 330, 0.3, 0.05, 'triangle', 0.12);
      if (how === 'soft') this._sweep(700, 180, 0.24, 0.9, 0.7);
      if (how === 'powder') { this._sweep(3200, 500, 0.5, 0.55, 0.5); }
      if (how === 'ash') { this._sweep(900, 160, 0.7, 0.75, 0.4); for (let i = 0; i < 14; i++) this.sound._hit(this.sound.ctx.currentTime + Math.random() * 0.4, 0.03, 0.16, 1200 + Math.random() * 2500, 1.6); }
      if (how === 'beans') for (let i = 0; i < 20; i++) this._note(520 + Math.random() * 900, 0.03 + Math.random() ** 1.5 * 0.9, 0.04, 0.05, 'triangle');
      if (how === 'crisp') for (let i = 0; i < 18; i++) this.sound._hit(this.sound.ctx.currentTime + Math.random() * 0.35, 0.025, 0.28, 2600 + Math.random() * 3600, 2.4);
    });
  }
  boing(k = 1) { this._play('boing', () => { this._glide(250 * k, 620 * k, 0.13, 0.055, 'triangle'); }); }
  bonk(k = 1) { this._play('bonk', () => { for (const [f, l, g] of [[330, 0.14, 0.2], [742, 0.08, 0.1], [1290, 0.04, 0.05]]) this._note(f * k, 0, l, g); }); }
  pop() { this._play('pop', () => this._glide(240, 980, 0.07, 0.16)); }
  plop() { this._play('plop', () => this._glide(420, 130, 0.12, 0.14)); }
  bang() { this._play('bang', () => { this._sweep(1800, 220, 0.2, 0.75, 0.5); this._glide(420, 90, 0.12, 0.2); }); }
  inflate(length) { this._play('inflate', () => { this._glide(170, 640, length, 0.055, 'triangle', 0.08); this._sweep(700, 2400, length, 0.12, 2, 0.08); }); }
  snap() { this._play('snap', () => { this.sound._hit(this.sound.ctx.currentTime, 0.03, 0.5, 2400, 3); this._note(1500, 0.002, 0.04, 0.08, 'triangle'); }); }
  sneeze() { this._play('sneeze', () => { this._sweep(3800, 900, 0.3, 0.55, 0.7); this._glide(720, 300, 0.16, 0.08, 'triangle'); }); }
  cough() { this._play('cough', () => { this._sweep(700, 330, 0.16, 1.2, 1); this._glide(210, 130, 0.13, 0.09, 'sawtooth'); }); }
  dizzy() { this._play('dizzy', () => { for (let i = 0; i < 12; i++) this._note(1180 + 320 * Math.sin(i * 1.1), 0.2 + i * 0.16, 0.2, 0.022); }); }
  hello() { this._play('hello', () => { this._note(660, 0, 0.16, 0.035, 'triangle'); this._note(880, 0.11, 0.24, 0.035, 'triangle'); }); }
  verdict(mood) {
    const tune = { happy: [[784, 0], [988, 0.1], [1319, 0.2]], normal: [[660, 0], [660, 0.14]], upset: [[330, 0], [277, 0.17]] }[mood];
    this._play(mood, () => { for (const [f, at] of tune) this._note(f, at, 0.26, 0.045, 'triangle'); });
  }
  thud() { this._play('thud', () => { this._glide(170, 58, 0.14, 0.13); this._sweep(620, 190, 0.12, 0.2, 0.8); }); }
  // A purse full of change comes down.
  purse() { this._play('purse', () => { this._glide(200, 70, 0.12, 0.09); for (let i = 0; i < 7; i++) this._note(2700 + Math.random() * 2600, 0.01 + i * 0.028 + Math.random() * 0.02, 0.12, 0.03 * 0.86 ** i); }); }
  // Off they go: a yelp, and small feet getting quieter.
  scurry() { this._play('scurry', () => { this._glide(520, 1150, 0.2, 0.05, 'triangle'); for (let i = 0; i < 12; i++) this._glide(i % 2 ? 250 : 215, 90, 0.07, 0.11 * 0.88 ** i, 'sine', 0.12 + i * 0.09); }); }
}
