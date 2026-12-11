// Procedural Zelda-inspired pentatonic chime & gentle breath audio (Web Audio API)
export class WetlandAudio {
  constructor() {
    this.enabled = false;
    this.ctx = null;
    this.breathGain = null;
    this.breathFilter = null;
  }

  init() {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();

    // Soft filtered pink-ish noise for gentle air-pump breath texture
    const bufferSize = this.ctx.sampleRate * 2;
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const out = noiseBuffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      out[i] = (b0 + b1 + b2) * 0.35;
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;

    this.breathFilter = this.ctx.createBiquadFilter();
    this.breathFilter.type = 'bandpass';
    this.breathFilter.frequency.value = 340;
    this.breathFilter.Q.value = 1.8;

    this.breathGain = this.ctx.createGain();
    this.breathGain.gain.value = 0.0;

    noise.connect(this.breathFilter);
    this.breathFilter.connect(this.breathGain);
    this.breathGain.connect(this.ctx.destination);
    noise.start();
  }

  toggle() {
    if (!this.ctx) this.init();
    this.enabled = !this.enabled;
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    if (!this.enabled && this.breathGain && this.ctx) {
      this.breathGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
    } else if (this.enabled) {
      this.playChime(523.25); // C5 greeting chime
    }
    return this.enabled;
  }

  playChime(freq = 587.33, duration = 0.75) {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 2, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    const g2 = this.ctx.createGain();
    g2.gain.value = 0.22;

    osc.connect(gain);
    osc2.connect(g2);
    g2.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(now);
    osc2.start(now);
    osc.stop(now + duration + 0.05);
    osc2.stop(now + duration + 0.05);
  }

  playPresetSwitch(preset) {
    const map = { water: 523.25, plants: 659.25, bird: 783.99 };
    this.playChime(map[preset] || 587.33, 0.9);
  }

  playDiscoveryChord() {
    if (!this.enabled || !this.ctx) return;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
      setTimeout(() => this.playChime(f, 1.1), idx * 95);
    });
  }

  updateBreath(level, velocity) {
    if (!this.enabled || !this.ctx || !this.breathGain) return;
    const speed = Math.min(1, Math.abs(velocity) * 1.4);
    const targetGain = speed * 0.055;
    const targetFreq = 260 + level * 420;
    this.breathGain.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.08);
    this.breathFilter.frequency.setTargetAtTime(targetFreq, this.ctx.currentTime, 0.08);
  }
}
