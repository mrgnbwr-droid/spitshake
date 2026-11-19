/**
 * Synthesized Web Audio API Sound Engine for SpitShake.
 * Produces tactile, playful, non-jarring audio feedback without external audio files.
 */
export class SoundEngine {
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
    this.muted = Boolean(muted);
  }

  /**
   * Tactile "ptoo + droplet plink" when spitting in palm.
   */
  playSpit() {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Short airy burst ("pt-")
    const bufferSize = Math.floor(ctx.sampleRate * 0.065);
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.35));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1400, now);
    filter.Q.setValueAtTime(3.2, now);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.28, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

    noise.connect(filter).connect(noiseGain).connect(ctx.destination);
    noise.start(now);

    // 2. Liquid droplet plink ("-ooip!")
    const osc = ctx.createOscillator();
    const dropGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now + 0.07);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.17);

    dropGain.gain.setValueAtTime(0.001, now + 0.065);
    dropGain.gain.linearRampToValueAtTime(0.22, now + 0.085);
    dropGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(dropGain).connect(ctx.destination);
    osc.start(now + 0.065);
    osc.stop(now + 0.23);
  }

  /**
   * Warm upward swoosh/tone when extending hand forward.
   */
  playExtend() {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(392, now + 0.18);

    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.23);
  }

  /**
   * Inviting two-note chime when counterparty holds out their prepped palm.
   */
  playCounterpartyWaiting() {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    [440, 554.37].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.1);
      gain.gain.setValueAtTime(0.12, now + idx * 0.1);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.1 + 0.25);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + idx * 0.1);
      osc.stop(now + idx * 0.1 + 0.26);
    });
  }

  /**
   * Subtle countdown tick in final 5 seconds.
   */
  playTick() {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(780, now);
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  /**
   * Satisfying palm clasp + 3 handshake pumps + warm honest major-9th seal chord!
   */
  playHandshakeSeal() {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Initial palm clasp slap
    const bufferSize = Math.floor(ctx.sampleRate * 0.09);
    const slapBuf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = slapBuf.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.22));
    }
    const slap = ctx.createBufferSource();
    slap.buffer = slapBuf;
    const slapFilter = ctx.createBiquadFilter();
    slapFilter.type = 'bandpass';
    slapFilter.frequency.setValueAtTime(950, now);
    const slapGain = ctx.createGain();
    slapGain.gain.setValueAtTime(0.35, now);
    slapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    slap.connect(slapFilter).connect(slapGain).connect(ctx.destination);
    slap.start(now);

    // 3 rhythmic low handshake pumps
    [0.05, 0.32, 0.59].forEach((offset) => {
      const thump = ctx.createOscillator();
      const thumpGain = ctx.createGain();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(145, now + offset);
      thump.frequency.exponentialRampToValueAtTime(58, now + offset + 0.14);
      thumpGain.gain.setValueAtTime(0.24, now + offset);
      thumpGain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.15);
      thump.connect(thumpGain).connect(ctx.destination);
      thump.start(now + offset);
      thump.stop(now + offset + 0.16);
    });

    // Warm honest chord (C4, E4, G4, B4, D5) when deal seals
    const chordStart = now + 0.82;
    [261.63, 329.63, 392.0, 493.88, 587.33].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, chordStart + idx * 0.035);
      gain.gain.setValueAtTime(0.001, chordStart + idx * 0.035);
      gain.gain.linearRampToValueAtTime(0.085, chordStart + idx * 0.035 + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0008, chordStart + 1.45);
      osc.connect(gain).connect(ctx.destination);
      osc.start(chordStart + idx * 0.035);
      osc.stop(chordStart + 1.5);
    });
  }
}
