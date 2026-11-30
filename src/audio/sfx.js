// سنتز صددرصد کدبنیان افکت‌های صوتی با Web Audio API (بدون فایل خارجی)

class SoundEffects {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  _ensureCtx() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(muted) {
    this.muted = muted;
  }

  _tone(freq, duration, type = 'sine', volume = 0.08, delay = 0) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playEncounter() {
    this._tone(523.25, 0.14, 'triangle', 0.06, 0);
    this._tone(659.25, 0.18, 'triangle', 0.06, 0.09);
  }

  playCorrect() {
    this._tone(523.25, 0.14, 'sine', 0.08, 0);
    this._tone(659.25, 0.14, 'sine', 0.08, 0.08);
    this._tone(783.99, 0.24, 'sine', 0.09, 0.16);
  }

  playWrong() {
    this._tone(240, 0.18, 'sawtooth', 0.05, 0);
    this._tone(185, 0.26, 'sawtooth', 0.05, 0.12);
  }

  playPass() {
    this._tone(523.25, 0.16, 'triangle', 0.09, 0);
    this._tone(659.25, 0.16, 'triangle', 0.09, 0.1);
    this._tone(783.99, 0.16, 'triangle', 0.09, 0.2);
    this._tone(1046.5, 0.42, 'triangle', 0.1, 0.32);
  }
}

export const sfx = new SoundEffects();
