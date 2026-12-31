class SoundFX {
  constructor() {
    this.muted = false;
    this.ctx = null;
  }

  ensureCtx() {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  tone(freq, duration = 0.12, type = 'sine', volume = 0.12, delay = 0) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  click() {
    this.tone(540, 0.06, 'triangle', 0.08);
  }

  correct() {
    this.tone(523.25, 0.12, 'sine', 0.12, 0);
    this.tone(659.25, 0.14, 'sine', 0.12, 0.09);
    this.tone(783.99, 0.2, 'sine', 0.13, 0.18);
  }

  wrong() {
    this.tone(240, 0.16, 'sawtooth', 0.08, 0);
    this.tone(180, 0.22, 'sawtooth', 0.08, 0.12);
  }

  go() {
    this.tone(880, 0.18, 'triangle', 0.14, 0);
  }

  tick() {
    this.tone(980, 0.07, 'square', 0.05);
  }

  roundStart() {
    this.tone(440, 0.1, 'triangle', 0.1, 0);
    this.tone(660, 0.12, 'triangle', 0.1, 0.09);
    this.tone(880, 0.16, 'triangle', 0.11, 0.18);
  }

  treasure() {
    [880, 1174.66, 1567.98].forEach((f, i) => this.tone(f, 0.14, 'sine', 0.11, i * 0.07));
  }

  bomb() {
    this.tone(120, 0.3, 'sawtooth', 0.12, 0);
    this.tone(70, 0.4, 'sawtooth', 0.1, 0.08);
  }

  win() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
      this.tone(f, 0.22, 'triangle', 0.12, idx * 0.1);
    });
  }
}

export const sfx = new SoundFX();
