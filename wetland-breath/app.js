import { WetlandScene } from './scene.js';
import { WetlandAudio } from './audio.js';

const PRESETS = {
  water: {
    period: 3.0,
    pwm: 60,
    name: 'Water · Radial Swell',
    points: [0.22, 0.85, 0.42, 0.92, 0.36, 0.74, 0.22]
  },
  plants: {
    period: 6.0,
    pwm: 40,
    name: 'Plants · Petal Unfold',
    points: [0.10, 0.36, 0.78, 0.96, 0.84, 0.38, 0.10]
  },
  bird: {
    period: 1.5,
    pwm: 80,
    name: 'Bird · Wing Lift',
    points: [0.14, 0.96, 0.20, 0.96, 0.18, 0.92, 0.14]
  }
};

const state = {
  preset: 'water',
  period: 3.0,
  pwm: 60,
  playing: true,
  holding: false,
  cyclePos: 0, // 0..1 across editable curve
  points: [...PRESETS.water.points],
  dragIdx: -1,
  hoverIdx: -1,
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
const resetCurveBtn = document.getElementById('resetCurveBtn');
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
const PAD_X = 14;
const PAD_Y = 12;

// Smooth Catmull-Rom interpolation across control points (t in [0, 1])
function sampleCurve(t) {
  const pts = state.points;
  const n = pts.length - 1;
  const scaled = Math.max(0, Math.min(0.9999, t)) * n;
  const i = Math.floor(scaled);
  const f = scaled - i;

  const p0 = pts[Math.max(0, i - 1)];
  const p1 = pts[i];
  const p2 = pts[Math.min(n, i + 1)];
  const p3 = pts[Math.min(n, i + 2)];

  const f2 = f * f;
  const f3 = f2 * f;
  const v = 0.5 * (
    (2 * p1) +
    (-p0 + p2) * f +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * f2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * f3
  );
  return Math.max(0.04, Math.min(1.0, v));
}

// Convert between canvas coordinates and curve control points
function getPointXY(idx) {
  const W = miniWave.width;
  const H = miniWave.height;
  const x = PAD_X + (idx / (state.points.length - 1)) * (W - PAD_X * 2);
  const y = H - PAD_Y - state.points[idx] * (H - PAD_Y * 2);
  return { x, y };
}

function pointerToCanvas(e) {
  const rect = miniWave.getBoundingClientRect();
  return {
    x: ((e.clientX - rect.left) / rect.width) * miniWave.width,
    y: ((e.clientY - rect.top) / rect.height) * miniWave.height
  };
}

function findNearestPoint(cx, cy) {
  let best = -1;
  let bestDist = 26; // generous touch/mouse hit radius
  for (let i = 0; i < state.points.length; i++) {
    const p = getPointXY(i);
    const d = Math.hypot(cx - p.x, cy - p.y);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

miniWave.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  miniWave.setPointerCapture(e.pointerId);
  const { x, y } = pointerToCanvas(e);
  let idx = findNearestPoint(x, y);
  if (idx === -1) {
    // Snap to closest horizontal slot so clicking anywhere on the curve immediately sculpts it!
    const normX = Math.max(0, Math.min(1, (x - PAD_X) / (miniWave.width - PAD_X * 2)));
    idx = Math.round(normX * (state.points.length - 1));
  }
  state.dragIdx = idx;
  updateDraggedPoint(y);
});

miniWave.addEventListener('pointermove', (e) => {
  const { x, y } = pointerToCanvas(e);
  if (state.dragIdx !== -1) {
    updateDraggedPoint(y);
  } else {
    state.hoverIdx = findNearestPoint(x, y);
  }
});

function endDrag() {
  state.dragIdx = -1;
}
miniWave.addEventListener('pointerup', endDrag);
miniWave.addEventListener('pointercancel', endDrag);
miniWave.addEventListener('pointerleave', () => { state.hoverIdx = -1; });

function updateDraggedPoint(cy) {
  const H = miniWave.height;
  const val = Math.max(0.05, Math.min(1.0, (H - PAD_Y - cy) / (H - PAD_Y * 2)));
  state.points[state.dragIdx] = val;
  // Keep endpoints matched for seamless looping
  if (state.dragIdx === 0) state.points[state.points.length - 1] = val;
  if (state.dragIdx === state.points.length - 1) state.points[0] = val;
}

// Reset curve button
resetCurveBtn.addEventListener('click', () => {
  state.points = [...PRESETS[state.preset].points];
  audio.playChime(659.25, 0.45);
});

// Preset switching
document.querySelectorAll('.rune-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const key = btn.dataset.preset;
    state.preset = key;
    state.period = PRESETS[key].period;
    state.pwm = PRESETS[key].pwm;
    state.points = [...PRESETS[key].points];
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
        questText.textContent = '✦ All 3 Wetland Breath forms discovered! Drag curve nodes or Hold to Breathe.';
        wetlandScene.triggerBurst();
        audio.playDiscoveryChord();
      } else {
        questText.textContent = `Switched to ${PRESETS[key].name} — drag the curve nodes to sculpt its breath!`;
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

function drawEditableCurve() {
  const W = miniWave.width;
  const H = miniWave.height;
  waveCtx.clearRect(0, 0, W, H);

  // Subtle horizontal grid lines
  waveCtx.strokeStyle = 'rgba(229, 200, 123, 0.14)';
  waveCtx.lineWidth = 1;
  waveCtx.setLineDash([3, 3]);
  waveCtx.beginPath();
  waveCtx.moveTo(PAD_X, H / 2);
  waveCtx.lineTo(W - PAD_X, H / 2);
  waveCtx.stroke();
  waveCtx.setLineDash([]);

  // Filled gradient under sculpted curve
  const grad = waveCtx.createLinearGradient(0, PAD_Y, 0, H - PAD_Y);
  grad.addColorStop(0, 'rgba(110, 242, 197, 0.30)');
  grad.addColorStop(1, 'rgba(110, 242, 197, 0.02)');

  const steps = 80;
  waveCtx.beginPath();
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const x = PAD_X + t * (W - PAD_X * 2);
    const v = sampleCurve(t);
    const y = H - PAD_Y - v * (H - PAD_Y * 2);
    if (s === 0) waveCtx.moveTo(x, y);
    else waveCtx.lineTo(x, y);
  }
  waveCtx.lineTo(W - PAD_X, H - PAD_Y);
  waveCtx.lineTo(PAD_X, H - PAD_Y);
  waveCtx.closePath();
  waveCtx.fillStyle = grad;
  waveCtx.fill();

  // Glowing curve stroke
  waveCtx.beginPath();
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const x = PAD_X + t * (W - PAD_X * 2);
    const v = sampleCurve(t);
    const y = H - PAD_Y - v * (H - PAD_Y * 2);
    if (s === 0) waveCtx.moveTo(x, y);
    else waveCtx.lineTo(x, y);
  }
  waveCtx.strokeStyle = state.holding ? '#E5C87B' : '#6EF2C5';
  waveCtx.lineWidth = 2.4;
  waveCtx.stroke();

  // Live playhead beam + glowing dot
  const playX = PAD_X + state.cyclePos * (W - PAD_X * 2);
  const playV = sampleCurve(state.cyclePos);
  const playY = H - PAD_Y - playV * (H - PAD_Y * 2);
  waveCtx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  waveCtx.lineWidth = 1.2;
  waveCtx.beginPath();
  waveCtx.moveTo(playX, PAD_Y - 4);
  waveCtx.lineTo(playX, H - PAD_Y + 4);
  waveCtx.stroke();

  waveCtx.fillStyle = '#FFFFFF';
  waveCtx.beginPath();
  waveCtx.arc(playX, playY, 4.2, 0, Math.PI * 2);
  waveCtx.fill();

  // Draggable control point handles
  for (let i = 0; i < state.points.length; i++) {
    const { x, y } = getPointXY(i);
    const active = i === state.dragIdx || i === state.hoverIdx;
    waveCtx.beginPath();
    waveCtx.arc(x, y, active ? 6.5 : 4.5, 0, Math.PI * 2);
    waveCtx.fillStyle = active ? '#E5C87B' : '#132A24';
    waveCtx.fill();
    waveCtx.lineWidth = 2;
    waveCtx.strokeStyle = active ? '#FFFFFF' : '#E5C87B';
    waveCtx.stroke();
  }
}

// Main animation loop
let last = performance.now();
function tick(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  state.prevBreath = state.breath;

  const maxTarget = state.pwm / 85;

  if (state.holding) {
    state.breath = Math.min(maxTarget, state.breath + dt * 0.95);
  } else if (state.playing) {
    state.cyclePos = (state.cyclePos + dt / state.period) % 1.0;
    const target = sampleCurve(state.cyclePos) * maxTarget;
    state.breath += (target - state.breath) * Math.min(1, dt * 10.0);
  } else {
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

  drawEditableCurve();
  audio.updateBreath(state.breath, vel);
  wetlandScene.update(dt, state.breath);

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
