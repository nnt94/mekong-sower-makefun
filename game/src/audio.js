// Mekong Sower — tiny WebAudio synth: engine hum, spray hiss, chimes.
// No audio files; everything is oscillators and filtered noise, and
// nothing starts until the first key press or click (browser policy).

export class SowerAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
    this.sprayGain = null;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const ctx = this.ctx;

    // Engine: two detuned saws through a lowpass, pitch follows speed.
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 82;
    const sub = ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.value = 41;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.6;
    this.engineOsc.connect(filter);
    sub.connect(subGain).connect(filter);
    filter.connect(this.engineGain).connect(ctx.destination);
    this.engineOsc.start();
    sub.start();
    this.subOsc = sub;

    // Spray: looping white noise through a bandpass, gain gated.
    const len = ctx.sampleRate * 1.5;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 2600;
    band.Q.value = 0.7;
    this.sprayGain = ctx.createGain();
    this.sprayGain.gain.value = 0.0;
    noise.connect(band).connect(this.sprayGain).connect(ctx.destination);
    noise.start();
  }

  setEngine(speedRatio, flying) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const base = 68 + speedRatio * 66;
    this.engineOsc.frequency.setTargetAtTime(base, t, 0.12);
    this.subOsc.frequency.setTargetAtTime(base / 2, t, 0.12);
    this.engineGain.gain.setTargetAtTime(
      this.muted || !flying ? 0.0 : 0.045 + speedRatio * 0.03, t, 0.15);
  }

  setSpray(on) {
    if (!this.ctx) return;
    this.sprayGain.gain.setTargetAtTime(
      this.muted || !on ? 0.0 : 0.055, this.ctx.currentTime, 0.06);
  }

  blip(freq, dur = 0.14, type = 'sine', vol = 0.12, slideTo = null) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + dur);
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur + 0.02);
  }

  fieldDone(combo) {
    const steps = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const note = steps[Math.min(combo, steps.length - 1)];
    this.blip(note, 0.22, 'sine', 0.14);
    this.blip(note * 2, 0.16, 'triangle', 0.05);
  }

  refill() { this.blip(392, 0.3, 'sine', 0.08, 587.33); }
  thud() { this.blip(96, 0.28, 'sine', 0.22, 48); }
  egret() { this.blip(1560, 0.1, 'square', 0.035, 1180); }
  buy() { this.blip(784, 0.12, 'triangle', 0.12); this.blip(1174.66, 0.2, 'triangle', 0.1); }
  denied() { this.blip(196, 0.18, 'square', 0.07, 147); }
  fanfare() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      setTimeout(() => this.blip(f, 0.34, 'triangle', 0.13), i * 130);
    });
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) { this.setSpray(false); this.setEngine(0, false); }
    return this.muted;
  }
}
