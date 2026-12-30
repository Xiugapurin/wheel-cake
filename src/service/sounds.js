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
  hello() { this._play('hello', () => { this._note(660, 0, 0.16, 0.035, 'triangle'); this._note(880, 0.11, 0.24, 0.035, 'triangle'); }); }
  verdict(mood) {
    const tune = { happy: [[784, 0], [988, 0.1], [1319, 0.2]], normal: [[660, 0], [660, 0.14]], upset: [[330, 0], [277, 0.17]] }[mood];
    this._play(mood, () => { for (const [f, at] of tune) this._note(f, at, 0.26, 0.045, 'triangle'); });
  }
}
