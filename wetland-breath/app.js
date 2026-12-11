import { WetlandScene } from './scene.js';
import { WetlandAudio } from './audio.js';

const PRESETS = {
  water:  { period: 3.0, pwm: 60, name: 'Water · Radial Swell' },
  plants: { period: 6.0, pwm: 40, name: 'Plants · Petal Unfold' },
  bird:   { period: 1.5, pwm: 80, name: 'Bird · Wing Lift' }
};

const state = {
  preset: 'water',
  period: 3.0,
  pwm: 60,
  playing: true,
  holding: false,
  phase: 0,
  breath: 0.25, // 0..1 normalized chamber inflation
  prevBreath: 0.25,
  discovered: new Set(['water'])
};

const container = document.getElementById('scene-container');
const wetlandScene = new WetlandScene(container);
const audio = new WetlandAudio();

// DOM elements
const staminaRing = document.getElementById('staminaRing');
const kpaVal = document.getElementById('kpaVal');
const periodSlider = document.getElementById('periodSlider');
const pwmSlider = document.getElementById('pwmSlider');
const periodVal = document.getElementById('periodVal');
const pwmVal = document.getElementById('pwmVal');
const playBtn = document.getElementById('playBtn');
const holdBtn = document.getElementById('holdBtn');
const soundBtn = document.getElementById('soundBtn');
const camResetBtn = document.getElementById('camResetBtn');
const teleToggleBtn = document.getElementById('teleToggleBtn');
const telemetryDrawer = document.getElementById('telemetryDrawer');
const phaseBadge = document.getElementById('phaseBadge');
const gpioMode = document.getElementById('gpioMode');
const pwmDuty = document.getElementById('pwmDuty');
const g26 = document.getElementById('g26');
const g27 = document.getElementById('g27');
const questText = document.getElementById('questText');
const questCount = document.getElementById('questCount');
const miniWave = document.getElementById('miniWave');
const waveCtx = miniWave.getContext('2d');

const RING_CIRCUMFERENCE = 2 * Math.PI * 22; // 138.23

// Preset switching
document.querySelectorAll('.rune-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const key = btn.dataset.preset;
    state.preset = key;
    state.period = PRESETS[key].period;
    state.pwm = PRESETS[key].pwm;
    state.playing = true;
    playBtn.textContent = '⏸';

    periodSlider.value = state.period;
    pwmSlider.value = state.pwm;
    periodVal.textContent = `${state.period.toFixed(1)}s`;
    pwmVal.textContent = `${state.pwm}%`;

    document.querySelectorAll('.rune-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    btn.classList.add('discovered');

    wetlandScene.setPreset(key);
    audio.playPresetSwitch(key);

    if (!state.discovered.has(key)) {
      state.discovered.add(key);
      questCount.textContent = `${state.discovered.size} / 3`;
      if (state.discovered.size === 3) {
        questText.textContent = '✦ All 3 Wetland Breath forms discovered! Drag to explore or Hold to Breathe.';
        wetlandScene.triggerBurst();
        audio.playDiscoveryChord();
      } else {
        questText.textContent = `Switched to ${PRESETS[key].name} — try discovering the remaining form!`;
      }
    }
  });
});

// Sliders
periodSlider.addEventListener('input', () => {
  state.period = parseFloat(periodSlider.value);
  periodVal.textContent = `${state.period.toFixed(1)}s`;
});

pwmSlider.addEventListener('input', () => {
  state.pwm = parseInt(pwmSlider.value, 10);
  pwmVal.textContent = `${state.pwm}%`;
});

// Play / Pause
playBtn.addEventListener('click', () => {
  state.playing = !state.playing;
  playBtn.textContent = state.playing ? '⏸' : '▶';
});

// Manual Hold-to-Breathe (mouse, touch, Spacebar)
function setHold(isDown) {
  state.holding = isDown;
  holdBtn.classList.toggle('holding', isDown);
}
holdBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); setHold(true); });
window.addEventListener('pointerup', () => setHold(false));
window.addEventListener('pointercancel', () => setHold(false));
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !e.repeat) {
    e.preventDefault();
    setHold(true);
  }
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space') setHold(false);
});

// Top-right utilities
soundBtn.addEventListener('click', () => {
  const on = audio.toggle();
  soundBtn.textContent = on ? '🔊 Sound' : '🔇 Sound';
  soundBtn.classList.toggle('active', on);
});

camResetBtn.addEventListener('click', () => {
  wetlandScene.resetCamera();
});

teleToggleBtn.addEventListener('click', () => {
  const open = telemetryDrawer.classList.toggle('open');
  teleToggleBtn.classList.toggle('active', open);
});

function drawMiniWave() {
  const W = miniWave.width;
  const H = miniWave.height;
  waveCtx.clearRect(0, 0, W, H);

  // Center guide
  waveCtx.strokeStyle = 'rgba(229, 200, 123, 0.22)';
  waveCtx.setLineDash([3, 3]);
  waveCtx.beginPath();
  waveCtx.moveTo(0, H / 2);
  waveCtx.lineTo(W, H / 2);
  waveCtx.stroke();
  waveCtx.setLineDash([]);

  const amp = (H * 0.36) * (state.pwm / 85);
  waveCtx.beginPath();
  for (let x = 0; x <= W; x++) {
    const t = (x / W) * Math.PI * 4 - state.phase;
    const y = H / 2 - Math.sin(t) * amp;
    if (x === 0) waveCtx.moveTo(x, y);
    else waveCtx.lineTo(x, y);
  }
  waveCtx.strokeStyle = state.holding ? '#E5C87B' : '#6EF2C5';
  waveCtx.lineWidth = 2.2;
  waveCtx.stroke();

  // Live dot
  const dotY = H - 6 - state.breath * (H - 12);
  waveCtx.fillStyle = '#FFFFFF';
  waveCtx.beginPath();
  waveCtx.arc(W / 2, dotY, 3.8, 0, Math.PI * 2);
  waveCtx.fill();
}

// Main animation loop
let last = performance.now();
function tick(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  state.prevBreath = state.breath;

  const maxTarget = state.pwm / 85; // normalized max pressure cap

  if (state.holding) {
    // Manual pump inflation toward safe cap
    state.breath = Math.min(maxTarget, state.breath + dt * 0.95);
  } else if (state.playing) {
    state.phase += (dt / state.period) * Math.PI * 2;
    const target = ((Math.sin(state.phase) + 1) / 2) * maxTarget;
    state.breath += (target - state.breath) * Math.min(1, dt * 8.0);
  } else {
    // Gentle passive deflate when paused
    state.breath = Math.max(0.04, state.breath - dt * 0.55);
  }

  const vel = (state.breath - state.prevBreath) / Math.max(0.001, dt);
  const inflating = vel > 0.015;
  const deflating = vel < -0.015;

  // Update Zelda Stamina Wheel (0..14.8 kPa safe range)
  const kpa = state.breath * 14.2;
  kpaVal.textContent = kpa.toFixed(1);
  const ratio = Math.min(1, kpa / 15.0);
  staminaRing.style.strokeDashoffset = (RING_CIRCUMFERENCE * (1 - ratio)).toFixed(2);
  staminaRing.classList.toggle('warn', kpa >= 11.8);

  // Update ESP32 Telemetry
  const duty = Math.round(state.breath * (state.pwm / 100) * 255);
  if (inflating) {
    phaseBadge.textContent = 'INFLATE ↑';
    phaseBadge.style.color = '#6EF2C5';
    gpioMode.textContent = 'MODE_INFLATE';
    g26.textContent = 'HIGH';
    g27.textContent = 'LOW';
  } else if (deflating) {
    phaseBadge.textContent = 'DEFLATE ↓';
    phaseBadge.style.color = '#E5C87B';
    gpioMode.textContent = 'MODE_DEFLATE';
    g26.textContent = 'LOW';
    g27.textContent = 'HIGH';
  } else {
    phaseBadge.textContent = 'HOLD · SAFE';
    phaseBadge.style.color = '#A9C2B6';
    gpioMode.textContent = 'MODE_HOLD';
    g26.textContent = 'LOW';
    g27.textContent = 'LOW';
  }
  pwmDuty.textContent = `${duty} / 255`;

  drawMiniWave();
  audio.updateBreath(state.breath, vel);
  wetlandScene.update(dt, state.breath);

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
