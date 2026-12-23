// Procedural WebAudio: engine drone, deresolve blasts, round cues. No assets.
export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.engine = null;
    this.noiseBuffer = null;
    this.muted = false;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(ctx.destination);

    const len = Math.floor(ctx.sampleRate * 1.2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buf;

    const gain = ctx.createGain();
    gain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 780;
    filter.Q.value = 5;

    const o1 = ctx.createOscillator();
    o1.type = 'sawtooth';
    o1.frequency.value = 52;
    const o2 = ctx.createOscillator();
    o2.type = 'square';
    o2.frequency.value = 26;
    const sub = ctx.createGain();
    sub.gain.value = 0.55;

    o1.connect(filter);
    o2.connect(sub).connect(filter);
    filter.connect(gain).connect(this.master);
    o1.start();
    o2.start();

    this.engine = { gain, filter, o1, o2 };
  }

  setEngine(speedNorm, boosting, active) {
    if (!this.engine || !this.ctx) return;
    const t = this.ctx.currentTime;
    const target = active ? 0.05 + speedNorm * 0.07 + (boosting ? 0.045 : 0) : 0;
    this.engine.gain.gain.setTargetAtTime(target, t, 0.12);
    this.engine.o1.frequency.setTargetAtTime(46 + speedNorm * 64 + (boosting ? 22 : 0), t, 0.1);
    this.engine.o2.frequency.setTargetAtTime(23 + speedNorm * 32 + (boosting ? 11 : 0), t, 0.1);
    this.engine.filter.frequency.setTargetAtTime(500 + speedNorm * 1400 + (boosting ? 500 : 0), t, 0.1);
  }

  noise(dur, freq, gainAmt, type = 'lowpass', sweepTo = null) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, ctx.currentTime);
    if (sweepTo) filter.frequency.exponentialRampToValueAtTime(sweepTo, ctx.currentTime + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gainAmt, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    src.connect(filter).connect(g).connect(this.master);
    src.start();
    src.stop(ctx.currentTime + dur);
  }

  tone(freq, dur, gainAmt = 0.2, type = 'sine', slideTo = null) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, ctx.currentTime);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gainAmt, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    o.connect(g).connect(this.master);
    o.start();
    o.stop(ctx.currentTime + dur);
  }

  crash() {
    this.noise(0.55, 2400, 0.5, 'lowpass', 120);
    this.tone(90, 0.5, 0.4, 'sine', 32);
    this.tone(1500, 0.14, 0.12, 'square', 300);
  }

  countBeep(final) {
    this.tone(final ? 880 : 520, final ? 0.35 : 0.12, 0.12, 'square');
  }

  boostWhoosh() {
    this.noise(0.3, 600, 0.12, 'bandpass', 2400);
  }

  win() {
    [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.tone(f, 0.5, 0.14, 'triangle'), i * 130));
  }

  lose() {
    [392, 330, 262, 196].forEach((f, i) => setTimeout(() => this.tone(f, 0.6, 0.14, 'sawtooth'), i * 170));
  }

  silence() {
    if (this.engine && this.ctx) {
      this.engine.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }
  }
}
