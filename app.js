// app.js — SnapFilter Studio (Fixed)

// ── State ──
let stream = null, animFrame = null;
let currentFilter = 'none';
let isRunning = false, compareMode = false;
let lastFrameTime = 0, fps = 0;
let imageMode = false;
let mediaRecorder = null, recChunks = [], isRecording = false;
let recInterval = null, recSeconds = 0;
let loadedImg = null; // keep reference to uploaded image

const FPS_HISTORY = 80;
let fpsHistory = new Array(FPS_HISTORY).fill(0);
let fpsMin = 999, fpsMax = 0, fpsSum = 0, fpsCount = 0;

const params = {
  brightness: 0, contrast: 1.0, blurRadius: 2,
  glitchOffset: 8, pixelSize: 10, noiseAmount: 30
};

// ── DOM ──
const video   = document.getElementById('video');
const canvas  = document.getElementById('canvas');
const ctx     = canvas.getContext('2d', { willReadFrequently: true });
const histCvs = document.getElementById('histCanvas');
const hCtx    = histCvs.getContext('2d');
const fpsCvs  = document.getElementById('fpsCanvas');
const fCtx    = fpsCvs.getContext('2d');

// ─────────────────────────────────────────────
// Camera
// ─────────────────────────────────────────────
async function startCamera() {
  // stop any existing stream first
  stopCamera(true);
  imageMode = false;
  loadedImg = null;

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false
    });
    video.srcObject = stream;

    // Use event listener (more reliable than onloadedmetadata assignment)
    video.addEventListener('loadedmetadata', onVideoReady, { once: true });
    // Fallback: if metadata already loaded
    if (video.readyState >= 2) onVideoReady();

    await video.play();
  } catch (e) {
    showToast('Camera error: ' + e.message, false);
  }
}

function onVideoReady() {
  canvas.width  = video.videoWidth  || 640;
  canvas.height = video.videoHeight || 480;
  document.getElementById('resInfo').textContent    = `${canvas.width}×${canvas.height}`;
  document.getElementById('sourceInfo').textContent = 'Camera';
  isRunning = true;
  document.getElementById('placeholder').style.display = 'none';
  document.getElementById('statusDot').classList.add('active');
  document.getElementById('statusText').textContent = 'LIVE';
  document.getElementById('scanOverlay').classList.add('active');
  cancelAnimationFrame(animFrame);
  render();
}

function stopCamera(silent = false) {
  if (stream) {
    stream.getTracks().forEach(t => t.stop());
    stream = null;
  }
  isRunning = false;
  imageMode = false;
  loadedImg = null;
  cancelAnimationFrame(animFrame);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!silent) {
    document.getElementById('placeholder').style.display = 'flex';
    document.getElementById('statusDot').classList.remove('active');
    document.getElementById('statusText').textContent = 'CAMERA OFFLINE';
    document.getElementById('fpsDisplay').textContent = '';
    document.getElementById('fpsInfo').textContent = '—';
    document.getElementById('sourceInfo').textContent = '—';
    document.getElementById('scanOverlay').classList.remove('active');
    stopRecord();
  }
}

// ─────────────────────────────────────────────
// Image Upload
// ─────────────────────────────────────────────
function loadImage(event) {
  const file = event.target.files[0];
  if (!file) return;
  const img = new Image();
  img.onload = () => {
    stopCamera(true);
    imageMode = true;
    isRunning  = true;
    loadedImg  = img;

    // scale down if too large
    const maxW = 1280, maxH = 720;
    let w = img.width, h = img.height;
    if (w > maxW || h > maxH) {
      const scale = Math.min(maxW / w, maxH / h);
      w = Math.round(w * scale);
      h = Math.round(h * scale);
    }
    canvas.width = w; canvas.height = h;

    document.getElementById('resInfo').textContent    = `${w}×${h}`;
    document.getElementById('sourceInfo').textContent = 'Image';
    document.getElementById('placeholder').style.display  = 'none';
    document.getElementById('statusDot').classList.add('active');
    document.getElementById('statusText').textContent = 'IMAGE MODE';
    document.getElementById('scanOverlay').classList.add('active');

    cancelAnimationFrame(animFrame);
    renderImage();
    showToast('✓ Image loaded!', true);
    URL.revokeObjectURL(img.src);
  };
  img.onerror = () => showToast('Failed to load image', false);
  img.src = URL.createObjectURL(file);
}

function renderImage() {
  if (!isRunning || !imageMode || !loadedImg) return;
  ctx.drawImage(loadedImg, 0, 0, canvas.width, canvas.height);
  processFrame();
  drawHistogram();
  animFrame = requestAnimationFrame(renderImage);
}

// ─────────────────────────────────────────────
// Render Loop (Camera)
// ─────────────────────────────────────────────
function render(timestamp = 0) {
  if (!isRunning || imageMode) return;

  // FPS calculation
  if (lastFrameTime) {
    const delta = timestamp - lastFrameTime;
    if (delta > 0) {
      fps = Math.round(1000 / delta);
      updateFpsStats(fps);
      document.getElementById('fpsDisplay').textContent = fps + ' FPS';
      document.getElementById('fpsInfo').textContent = fps + ' fps';
    }
  }
  lastFrameTime = timestamp;

  // Draw raw camera frame first
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

  if (compareMode) {
    // Left half: original (already drawn), Right half: filtered
    const half = canvas.width >> 1;
    // Get right half of original
    const origRight = ctx.getImageData(half, 0, half, canvas.height);
    // Get full filtered frame
    const fullData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const filtered = applyFilter(fullData);
    // Redraw original
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    // Paste filtered right half
    const filtRight = ctx.createImageData(half, canvas.height);
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < half; x++) {
        const si = (y * canvas.width + (x + half)) * 4;
        const di = (y * half + x) * 4;
        filtRight.data[di]   = filtered.data[si];
        filtRight.data[di+1] = filtered.data[si+1];
        filtRight.data[di+2] = filtered.data[si+2];
        filtRight.data[di+3] = filtered.data[si+3];
      }
    }
    ctx.putImageData(filtRight, half, 0);
    // Divider line
    ctx.save();
    ctx.strokeStyle = 'rgba(154,110,78,0.9)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath(); ctx.moveTo(half, 0); ctx.lineTo(half, canvas.height); ctx.stroke();
    ctx.font = 'bold 13px "Space Mono"';
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillText('ORIGINAL', 12, 28);
    ctx.fillText('FILTERED', half + 12, 28);
    ctx.restore();
  } else {
    processFrame();
  }

  drawHistogram();
  drawFpsGraph();
  animFrame = requestAnimationFrame(render);
}

// Apply current filter + slider adjustments to canvas
function processFrame() {
  if (currentFilter !== 'none') {
    const d = ctx.getImageData(0, 0, canvas.width, canvas.height);
    ctx.putImageData(applyFilter(d), 0, 0);
  }
  // Always apply brightness/contrast sliders (even with no filter)
  if (params.brightness !== 0 || params.contrast !== 1.0) {
    const d = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < d.data.length; i += 4) {
      d.data[i]   = clamp(d.data[i]   * params.contrast + params.brightness);
      d.data[i+1] = clamp(d.data[i+1] * params.contrast + params.brightness);
      d.data[i+2] = clamp(d.data[i+2] * params.contrast + params.brightness);
    }
    ctx.putImageData(d, 0, 0);
  }
}

// ─────────────────────────────────────────────
// Histogram
// ─────────────────────────────────────────────
function drawHistogram() {
  const w = histCvs.width, h = histCvs.height;
  hCtx.clearRect(0, 0, w, h);
  if (!isRunning) return;

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const rH = new Float32Array(256), gH = new Float32Array(256), bH = new Float32Array(256);
  for (let i = 0; i < imgData.data.length; i += 4) {
    rH[imgData.data[i]]++;
    gH[imgData.data[i+1]]++;
    bH[imgData.data[i+2]]++;
  }
  const max = Math.max(...rH, ...gH, ...bH) || 1;

  const drawCh = (hist, color) => {
    hCtx.beginPath();
    for (let i = 0; i < 256; i++) {
      const x = (i / 255) * w;
      const y = h - (hist[i] / max) * h * 0.95;
      i === 0 ? hCtx.moveTo(x, y) : hCtx.lineTo(x, y);
    }
    hCtx.lineTo(w, h); hCtx.lineTo(0, h);
    hCtx.closePath();
    hCtx.fillStyle = color;
    hCtx.fill();
  };

  drawCh(rH, 'rgba(154,110,78,0.55)');
  drawCh(gH, 'rgba(200,150,100,0.45)');
  drawCh(bH, 'rgba(253,186,116,0.45)');

  const rPeak = rH.indexOf(Math.max(...rH));
  document.getElementById('histNote').textContent = `Peak R: ${rPeak}`;
}

// ─────────────────────────────────────────────
// FPS Graph
// ─────────────────────────────────────────────
function updateFpsStats(f) {
  fpsHistory.shift(); fpsHistory.push(f);
  fpsMin = Math.min(fpsMin, f);
  fpsMax = Math.max(fpsMax, f);
  fpsSum += f; fpsCount++;
  document.getElementById('fpsMin').textContent = fpsMin;
  document.getElementById('fpsMax').textContent = fpsMax;
  document.getElementById('fpsAvg').textContent = Math.round(fpsSum / fpsCount);
}

function drawFpsGraph() {
  const w = fpsCvs.width, h = fpsCvs.height;
  fCtx.clearRect(0, 0, w, h);
  const max = Math.max(...fpsHistory, 60) || 60;
  fCtx.beginPath();
  fpsHistory.forEach((v, i) => {
    const x = (i / FPS_HISTORY) * w;
    const y = h - (v / max) * h * 0.9;
    i === 0 ? fCtx.moveTo(x, y) : fCtx.lineTo(x, y);
  });
  fCtx.strokeStyle = 'rgba(154,110,78,0.8)';
  fCtx.lineWidth = 1.5;
  fCtx.stroke();
  // 60fps line
  const ref = h - (60 / max) * h * 0.9;
  fCtx.beginPath(); fCtx.moveTo(0, ref); fCtx.lineTo(w, ref);
  fCtx.strokeStyle = 'rgba(253,186,116,0.35)';
  fCtx.lineWidth = 1; fCtx.setLineDash([4, 4]);
  fCtx.stroke(); fCtx.setLineDash([]);
}

// ─────────────────────────────────────────────
// Recording
// ─────────────────────────────────────────────
function toggleRecord() {
  if (!isRunning) { showToast('Start camera first!', false); return; }
  if (imageMode)  { showToast('Recording only works with camera!', false); return; }
  isRecording ? stopRecord() : startRecord();
}

function startRecord() {
  recChunks = [];
  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
    ? 'video/webm;codecs=vp9' : 'video/webm';
  const recStream = canvas.captureStream(30);
  mediaRecorder = new MediaRecorder(recStream, { mimeType });
  mediaRecorder.ondataavailable = e => e.data.size && recChunks.push(e.data);
  mediaRecorder.onstop = () => {
    const blob = new Blob(recChunks, { type: 'video/webm' });
    Object.assign(document.createElement('a'), {
      download: `snapfilter-${currentFilter}-${Date.now()}.webm`,
      href: URL.createObjectURL(blob)
    }).click();
    showToast('✓ Video saved!', true);
  };
  mediaRecorder.start();
  isRecording = true; recSeconds = 0;
  document.getElementById('recBadge').style.display = 'block';
  document.getElementById('recordBtn').classList.add('recording');
  recInterval = setInterval(() => {
    recSeconds++;
    const m = Math.floor(recSeconds / 60), s = recSeconds % 60;
    document.getElementById('recTimer').textContent = `${m}:${s.toString().padStart(2, '0')}`;
  }, 1000);
}

function stopRecord() {
  if (!isRecording) return;
  isRecording = false;
  mediaRecorder?.stop();
  clearInterval(recInterval);
  document.getElementById('recBadge').style.display = 'none';
  document.getElementById('recordBtn').classList.remove('recording');
}

// ─────────────────────────────────────────────
// Filter Metadata
// ─────────────────────────────────────────────
const filterMeta = {
  none:       { name: 'None',          algo: 'Passthrough',          tags: ['Sampling'] },
  grayscale:  { name: 'Grayscale',     algo: 'Weighted Luminance',   tags: ['Pixel Processing', 'Intensity Transform'] },
  sepia:      { name: 'Sepia',         algo: 'Color Matrix 3×3',     tags: ['Pixel Processing', 'Color Space'] },
  blur:       { name: 'Gaussian Blur', algo: 'Convolution Kernel',   tags: ['Convolution', 'Low-Pass Filter'] },
  sharpen:    { name: 'Sharpen',       algo: 'Laplacian 3×3',        tags: ['Convolution', 'High-Pass Filter'] },
  brightness: { name: 'Brightness',    algo: 'Offset Transform',     tags: ['Intensity Transform'] },
  contrast:   { name: 'Contrast',      algo: 'Gain Transform',       tags: ['Intensity Transform'] },
  invert:     { name: 'Invert',        algo: 'Complement 255−x',     tags: ['Pixel Processing'] },
  glitch:     { name: 'RGB Glitch',    algo: 'Channel Displacement', tags: ['Pixel Processing', 'Spatial Shift'] },
  edge:       { name: 'Edge Detect',   algo: 'Sobel Operator',       tags: ['Convolution', 'Gradient'] },
  emboss:     { name: 'Emboss',        algo: 'Directional Kernel',   tags: ['Convolution', 'Texture'] },
  pixelate:   { name: 'Pixelate',      algo: 'Block Averaging',      tags: ['Spatial Reduction', 'Sampling'] },
  vignette:   { name: 'Vignette',      algo: 'Radial Darkening',     tags: ['Spatial Filter', 'Masking'] },
  noise:      { name: 'Noise',         algo: 'Random Perturbation',  tags: ['Signal Noise', 'Stochastic'] },
};

function setFilter(name) {
  currentFilter = name;
  document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
  const btn = document.getElementById('f-' + name);
  if (btn) btn.classList.add('active');
  const m = filterMeta[name] || filterMeta.none;
  document.getElementById('activeFilterName').textContent = m.name;
  document.getElementById('algoInfo').textContent = m.algo;
  const badge = document.getElementById('filterBadge');
  badge.textContent = m.name.toUpperCase();
  badge.style.display = name === 'none' ? 'none' : 'block';
  const colors = ['tag-pink', 'tag-blue', 'tag-green'];
  document.getElementById('dspTags').innerHTML =
    m.tags.map((t, i) => `<span class="tag ${colors[i % 3]}">${t}</span>`).join('');
}

// ─────────────────────────────────────────────
// Sliders
// ─────────────────────────────────────────────
document.getElementById('brightnessSlider').addEventListener('input', function () {
  params.brightness = +this.value;
  document.getElementById('brightVal').textContent = this.value;
});
document.getElementById('contrastSlider').addEventListener('input', function () {
  params.contrast = this.value / 10;
  document.getElementById('contrastVal').textContent = params.contrast.toFixed(1);
});
document.getElementById('blurSlider').addEventListener('input', function () {
  params.blurRadius = +this.value;
  document.getElementById('blurVal').textContent = this.value;
});
document.getElementById('glitchSlider').addEventListener('input', function () {
  params.glitchOffset = +this.value;
  document.getElementById('glitchVal').textContent = this.value;
});
document.getElementById('pixelSlider').addEventListener('input', function () {
  params.pixelSize = +this.value;
  document.getElementById('pixelVal').textContent = this.value;
});
document.getElementById('noiseSlider').addEventListener('input', function () {
  params.noiseAmount = +this.value;
  document.getElementById('noiseVal').textContent = this.value;
});

// ─────────────────────────────────────────────
// Controls
// ─────────────────────────────────────────────
function toggleCompare() {
  compareMode = !compareMode;
  document.getElementById('compareBtn').classList.toggle('active', compareMode);
}

function saveSnapshot() {
  if (!isRunning) { showToast('Start camera or load image first!', false); return; }
  Object.assign(document.createElement('a'), {
    download: `snapfilter-${currentFilter}-${Date.now()}.png`,
    href: canvas.toDataURL()
  }).click();
  showToast('✓ Snapshot saved!', true);
}

function showToast(msg, success) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast' + (success ? ' success' : ' error') + ' show';
  setTimeout(() => t.classList.remove('show'), 2500);
}

// ─────────────────────────────────────────────
// Keyboard Shortcuts
// ─────────────────────────────────────────────
const filterKeys = ['none','grayscale','sepia','blur','sharpen','brightness','contrast','invert'];

document.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  switch (e.key) {
    case ' ':  e.preventDefault(); isRunning && !imageMode ? stopCamera() : startCamera(); break;
    case 's': case 'S': saveSnapshot(); break;
    case 'c': case 'C': toggleCompare(); break;
    case 'r': case 'R': toggleRecord(); break;
    default:
      const n = parseInt(e.key);
      if (n >= 1 && n <= 8) setFilter(filterKeys[n - 1]);
  }
});

// ── Init ──
setFilter('none');
