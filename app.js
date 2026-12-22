const BUILD_ID = 'P4V10';
const fileInput = document.querySelector('#video-file');
const fileName = document.querySelector('#file-name');
const generateButton = document.querySelector('#generate');
const frameCanvas = document.querySelector('#frame-canvas');
const progressPanel = document.querySelector('#progress-panel');
const progressBar = document.querySelector('#progress-bar');
const progressPercent = document.querySelector('#progress-percent');
const progressDetail = document.querySelector('#progress-detail');
const resultPanel = document.querySelector('#result-panel');
const resultImages = document.querySelector('#result-images');
const resultSize = document.querySelector('#result-size');
const resultSummary = document.querySelector('#result-summary');
const previewPanel = document.querySelector('#preview-panel');
const previewImage = document.querySelector('#preview-image');
const previewFrame = document.querySelector('#preview-frame');
const errorBox = document.querySelector('#error');
const debugLog = document.querySelector('#debug-log');
const stabilizationToggle = document.querySelector('#stabilize');
const stabilizationOptions = document.querySelector('#stabilization-options');
const customMatchAreaToggle = document.querySelector('#use-custom-match-area');
const customMatchControls = document.querySelector('#custom-match-controls');
const matchAreaPicker = document.querySelector('#match-area-picker');
const matchAreaCanvas = document.querySelector('#match-area-canvas');
const matchAreaStatus = document.querySelector('#match-area-status');
const openMatchAreaPickerButton = document.querySelector('#open-match-area-picker');
const limitTimeRangeToggle = document.querySelector('#limit-time-range');
const timeRangeControls = document.querySelector('#time-range-controls');
const rangeStartInput = document.querySelector('#range-start');
const rangeEndInput = document.querySelector('#range-end');
const trimPreviewVideo = document.querySelector('#trim-preview-video');
const trimPreviewStatus = document.querySelector('#trim-preview-status');
const trimRangeSelection = document.querySelector('#trim-range-selection');
const trimPlayheadMarker = document.querySelector('#trim-playhead-marker');
const previewSelectedRangeButton = document.querySelector('#preview-selected-range');
const setRangeStartButton = document.querySelector('#set-range-start');
const setRangeEndButton = document.querySelector('#set-range-end');
const traceCompositeToggle = document.querySelector('#enable-trace-composite');
const traceControls = document.querySelector('#trace-controls');
const traceBackgroundMode = document.querySelector('#trace-background-mode');
const traceBackgroundSampleControls = document.querySelector('#trace-background-sample-controls');
const traceSampleCount = document.querySelector('#trace-sample-count');
const traceDetectionScale = document.querySelector('#trace-detect-scale');
const traceSensitivity = document.querySelector('#trace-sensitivity');
const reviewMotionTracesButton = document.querySelector('#review-motion-traces');
const traceReviewStatus = document.querySelector('#trace-review-status');
const traceReview = document.querySelector('#trace-review');
const traceReviewCanvas = document.querySelector('#trace-review-canvas');
const traceReviewFrameSlider = document.querySelector('#trace-review-frame');
const traceReviewFrameLabel = document.querySelector('#trace-review-frame-label');
const traceQualityFilter = document.querySelector('#trace-quality-filter');
const traceQualityValue = document.querySelector('#trace-quality-value');
const traceList = document.querySelector('#trace-list');
const traceSelectionStatus = document.querySelector('#trace-selection-status');
const mergeSelectedTracesButton = document.querySelector('#merge-selected-traces');
const splitSelectedTracesButton = document.querySelector('#split-selected-traces');
const showMoreTracesButton = document.querySelector('#show-more-traces');

let selectedFile = null;
let outputUrls = [];
let previewUrl = null;
let alignmentRuntimePromise = null;
let mediaRuntimePromise = null;
let matchAreaSelection = null;
let matchAreaBaseImage = null;
let matchAreaDrag = null;
let trimPreviewUrl = null;
let trimRangePlaybackEnd = null;
let trimPreviewFailed = false;
let traceReviewProcessor = null;
let traceReviewRecords = [];
let traceReviewGroups = [];
let selectedTraceIds = new Set();
let traceReviewBackground = null;
let traceReviewConfigKey = null;
let traceReviewFrameTimestamps = [];
let traceReviewTrackStart = 0;
let traceReviewSink = null;
let traceReviewInput = null;
let traceReviewScanCanvas = null;
let traceReviewOverlay = null;
let traceReviewFrameRequest = 0;
let nextTraceGroupId = 1;
let traceVisibleLimit = 100;
let traceAnalysisRunning = false;
let traceLockedControlStates = null;

function loadMediaRuntime() {
  if (!mediaRuntimePromise) {
    mediaRuntimePromise = import('https://cdn.jsdelivr.net/npm/mediabunny@1.66.8/dist/bundles/mediabunny.mjs')
      .catch(error => { mediaRuntimePromise = null; throw error; });
  }
  return mediaRuntimePromise;
}

function updateAlignmentOptions() {
  stabilizationOptions.hidden = !stabilizationToggle.checked;
  customMatchAreaToggle.disabled = !stabilizationToggle.checked;
  if (!stabilizationToggle.checked) {
    customMatchAreaToggle.checked = false;
    customMatchControls.hidden = true;
    matchAreaPicker.hidden = true;
  }
}

stabilizationToggle.addEventListener('change', () => { updateAlignmentOptions(); invalidateTraceReview(); });
updateAlignmentOptions();

customMatchAreaToggle.addEventListener('change', () => {
  invalidateTraceReview();
  customMatchControls.hidden = !customMatchAreaToggle.checked;
  if (customMatchAreaToggle.checked && !matchAreaSelection) {
    matchAreaStatus.textContent = selectedFile ? 'Open the first frame and trace a lasso around a matching area.' : 'Choose a video first.';
  }
  if (!customMatchAreaToggle.checked) matchAreaPicker.hidden = true;
});

limitTimeRangeToggle.addEventListener('change', () => {
  invalidateTraceReview();
  timeRangeControls.hidden = !limitTimeRangeToggle.checked;
  if (limitTimeRangeToggle.checked) {
    if (selectedFile && !trimPreviewUrl) {
      trimPreviewFailed = false;
      trimPreviewUrl = URL.createObjectURL(selectedFile);
      trimPreviewVideo.src = trimPreviewUrl;
      trimPreviewVideo.load();
      trimPreviewStatus.textContent = 'Loading video preview…';
    } else {
      updateTrimPreviewStatus();
    }
  } else {
    trimPreviewVideo.pause();
    trimPreviewVideo.removeAttribute('src');
    trimPreviewVideo.load();
    if (trimPreviewUrl) URL.revokeObjectURL(trimPreviewUrl);
    trimPreviewUrl = null;
    trimRangePlaybackEnd = null;
    trimPreviewFailed = false;
    setRangeStartButton.disabled = true;
    setRangeEndButton.disabled = true;
    previewSelectedRangeButton.disabled = true;
  }
});

function formatPreviewSeconds(seconds) {
  return Number.isFinite(seconds) ? `${seconds.toFixed(2)} s` : '—';
}

function updateTrimPreviewStatus() {
  if (!selectedFile) {
    trimPreviewStatus.textContent = 'Choose a video to preview and set trim points.';
    return;
  }
  if (trimPreviewFailed) {
    trimPreviewStatus.textContent = 'Video preview is unavailable in this browser. Enter the trim times directly below.';
    return;
  }
  if (!Number.isFinite(trimPreviewVideo.duration) || trimPreviewVideo.duration <= 0) {
    trimPreviewStatus.textContent = 'Loading video preview…';
    return;
  }
  const start = Number(rangeStartInput.value);
  const end = rangeEndInput.value.trim() ? Number(rangeEndInput.value) : trimPreviewVideo.duration;
  trimPreviewStatus.textContent = `Playhead ${formatPreviewSeconds(trimPreviewVideo.currentTime)} of ${formatPreviewSeconds(trimPreviewVideo.duration)} · selected ${formatPreviewSeconds(start)} to ${formatPreviewSeconds(end)}.`;
  const duration = trimPreviewVideo.duration;
  const validRange = Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start && end <= duration;
  previewSelectedRangeButton.disabled = !validRange;
  if (validRange) {
    trimRangeSelection.style.left = `${Math.max(0, Math.min(100, start / duration * 100))}%`;
    trimRangeSelection.style.width = `${Math.max(0, Math.min(100, (end - start) / duration * 100))}%`;
  } else {
    trimRangeSelection.style.left = '0%';
    trimRangeSelection.style.width = '0%';
  }
  trimPlayheadMarker.style.left = `${Math.max(0, Math.min(100, trimPreviewVideo.currentTime / duration * 100))}%`;
}

trimPreviewVideo.addEventListener('loadedmetadata', () => {
  if (!limitTimeRangeToggle.checked || !selectedFile) return;
  trimPreviewFailed = false;
  setRangeStartButton.disabled = false;
  setRangeEndButton.disabled = false;
  updateTrimPreviewStatus();
});
trimPreviewVideo.addEventListener('error', () => {
  if (!limitTimeRangeToggle.checked || !selectedFile) return;
  trimPreviewFailed = true;
  setRangeStartButton.disabled = true;
  setRangeEndButton.disabled = true;
  previewSelectedRangeButton.disabled = true;
  updateTrimPreviewStatus();
});
trimPreviewVideo.addEventListener('timeupdate', () => {
  if (trimRangePlaybackEnd !== null && trimPreviewVideo.currentTime >= trimRangePlaybackEnd) {
    trimPreviewVideo.pause();
    trimRangePlaybackEnd = null;
  }
  updateTrimPreviewStatus();
});
rangeStartInput.addEventListener('input', () => { trimRangePlaybackEnd = null; updateTrimPreviewStatus(); invalidateTraceReview(); });
rangeEndInput.addEventListener('input', () => { trimRangePlaybackEnd = null; updateTrimPreviewStatus(); invalidateTraceReview(); });
setRangeStartButton.addEventListener('click', () => {
  trimRangePlaybackEnd = null;
  rangeStartInput.value = trimPreviewVideo.currentTime.toFixed(2);
  updateTrimPreviewStatus();
  invalidateTraceReview();
});
setRangeEndButton.addEventListener('click', () => {
  trimRangePlaybackEnd = null;
  rangeEndInput.value = trimPreviewVideo.currentTime.toFixed(2);
  updateTrimPreviewStatus();
  invalidateTraceReview();
});
previewSelectedRangeButton.addEventListener('click', async () => {
  const start = Number(rangeStartInput.value);
  const end = rangeEndInput.value.trim() ? Number(rangeEndInput.value) : trimPreviewVideo.duration;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end > trimPreviewVideo.duration) {
    trimPreviewStatus.textContent = 'Choose a valid start and end before previewing the selected range.';
    return;
  }
  trimRangePlaybackEnd = end;
  trimPreviewVideo.currentTime = start;
  try {
    await trimPreviewVideo.play();
  } catch {
    trimRangePlaybackEnd = null;
    trimPreviewStatus.textContent = 'Use the video controls to play the selected range.';
  }
});

function polygonArea(points) {
  if (!points || points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const next = points[(i + 1) % points.length];
    sum += points[i].x * next.y - next.x * points[i].y;
  }
  return Math.abs(sum) / 2;
}

function renderMatchArea(points = matchAreaSelection) {
  if (!matchAreaBaseImage) return;
  const context = matchAreaCanvas.getContext('2d');
  const width = matchAreaCanvas.width;
  const height = matchAreaCanvas.height;
  context.putImageData(matchAreaBaseImage, 0, 0);
  if (!points || points.length < 3) return;
  const scaledPoints = points.map(point => ({ x: point.x * width, y: point.y * height }));
  context.fillStyle = 'rgba(10, 25, 18, 0.48)';
  context.beginPath();
  context.rect(0, 0, width, height);
  context.moveTo(scaledPoints[0].x, scaledPoints[0].y);
  for (let i = 1; i < scaledPoints.length; i += 1) context.lineTo(scaledPoints[i].x, scaledPoints[i].y);
  context.closePath();
  context.fill('evenodd');
  context.strokeStyle = '#e36f39';
  context.lineWidth = Math.max(2, width / 420);
  context.beginPath();
  context.moveTo(scaledPoints[0].x, scaledPoints[0].y);
  for (let i = 1; i < scaledPoints.length; i += 1) context.lineTo(scaledPoints[i].x, scaledPoints[i].y);
  context.closePath();
  context.stroke();
}

function matchAreaPoint(event) {
  const bounds = matchAreaCanvas.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
    y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)),
  };
}

async function showMatchAreaPicker() {
  if (!selectedFile) return;
  matchAreaPicker.hidden = false;
  openMatchAreaPickerButton.disabled = true;
  openMatchAreaPickerButton.textContent = 'Loading first frame…';
  matchAreaStatus.textContent = 'Loading the first frame from this video…';
  try {
    if (!matchAreaBaseImage) {
      const { Input, BlobSource, ALL_FORMATS, VideoSampleSink } = await loadMediaRuntime();
      let input = null;
      let sample = null;
      try {
        input = new Input({ formats: ALL_FORMATS, source: new BlobSource(selectedFile) });
        const track = await input.getPrimaryVideoTrack();
        if (!track || !await track.canDecode()) throw new Error('This browser cannot decode a frame for the matching-area preview.');
        const width = await track.getDisplayWidth();
        const height = await track.getDisplayHeight();
        const timestamp = await track.getFirstTimestamp();
        const sink = new VideoSampleSink(track);
        sample = await sink.getSample(timestamp);
        if (!sample) throw new Error('Could not decode the first frame for the matching-area preview.');
        const scale = Math.min(1, 960 / width, 600 / height);
        matchAreaCanvas.width = Math.max(1, Math.round(width * scale));
        matchAreaCanvas.height = Math.max(1, Math.round(height * scale));
        const context = matchAreaCanvas.getContext('2d', { willReadFrequently: true });
        sample.draw(context, 0, 0, matchAreaCanvas.width, matchAreaCanvas.height);
        matchAreaBaseImage = context.getImageData(0, 0, matchAreaCanvas.width, matchAreaCanvas.height);
        renderMatchArea();
      } finally {
        sample?.close();
        await input?.dispose?.();
      }
    }
    matchAreaStatus.textContent = matchAreaSelection
      ? `Lasso selected: about ${Math.round(polygonArea(matchAreaSelection) * 100)}% of the frame.`
      : 'Trace a lasso around the landscape area to use for matching.';
  } catch (error) {
    matchAreaPicker.hidden = true;
    matchAreaStatus.textContent = `Could not load the frame: ${error?.message || error}`;
  } finally {
    openMatchAreaPickerButton.disabled = !selectedFile;
    openMatchAreaPickerButton.textContent = matchAreaSelection ? 'Adjust lasso' : 'Draw matching area on first frame';
  }
}

openMatchAreaPickerButton.addEventListener('click', showMatchAreaPicker);
document.querySelector('#clear-match-area').addEventListener('click', () => {
  invalidateTraceReview();
  matchAreaSelection = null;
  renderMatchArea(null);
  matchAreaStatus.textContent = 'No lasso selected. Trace around the landscape area.';
  openMatchAreaPickerButton.textContent = 'Draw matching area on first frame';
});
document.querySelector('#close-match-area-picker').addEventListener('click', () => { matchAreaPicker.hidden = true; });

matchAreaCanvas.addEventListener('pointerdown', event => {
  if (!matchAreaBaseImage) return;
  event.preventDefault();
  matchAreaDrag = [matchAreaPoint(event)];
  matchAreaCanvas.setPointerCapture(event.pointerId);
});
matchAreaCanvas.addEventListener('pointermove', event => {
  if (!matchAreaDrag) return;
  const point = matchAreaPoint(event);
  const previous = matchAreaDrag[matchAreaDrag.length - 1];
  const distance = Math.hypot((point.x - previous.x) * matchAreaCanvas.width, (point.y - previous.y) * matchAreaCanvas.height);
  if (distance >= 3) matchAreaDrag.push(point);
  renderMatchArea(matchAreaDrag);
});
matchAreaCanvas.addEventListener('pointerup', event => {
  if (!matchAreaDrag) return;
  const finalPoint = matchAreaPoint(event);
  const previous = matchAreaDrag[matchAreaDrag.length - 1];
  if (Math.hypot((finalPoint.x - previous.x) * matchAreaCanvas.width, (finalPoint.y - previous.y) * matchAreaCanvas.height) >= 1) matchAreaDrag.push(finalPoint);
  const polygon = matchAreaDrag;
  matchAreaDrag = null;
  const areaInPixels = polygonArea(polygon) * matchAreaCanvas.width * matchAreaCanvas.height;
  if (polygon.length < 3 || areaInPixels < 350) {
    renderMatchArea();
    matchAreaStatus.textContent = 'That lasso is too small. Trace a larger landscape area.';
    return;
  }
  matchAreaSelection = polygon.map(point => ({ ...point }));
  invalidateTraceReview();
  renderMatchArea();
  matchAreaStatus.textContent = `Lasso selected: about ${Math.round(polygonArea(polygon) * 100)}% of the frame.`;
  openMatchAreaPickerButton.textContent = 'Adjust lasso';
});
matchAreaCanvas.addEventListener('pointercancel', () => {
  matchAreaDrag = null;
  renderMatchArea();
});

async function loadAlignmentRuntime() {
  if (!alignmentRuntimePromise) {
    alignmentRuntimePromise = (async () => {
      if (typeof window.loadPyodide !== 'function') throw new Error('Could not load the Python runtime from the Pyodide CDN.');
      const pyodide = await window.loadPyodide({ indexURL: 'https://cdn.jsdelivr.net/pyodide/v0.28.1/full/' });
      await pyodide.loadPackage('opencv-python');
      const response = await fetch(`alignment.py?v=${BUILD_ID}`);
      if (!response.ok) throw new Error('Could not load the OpenCV alignment module.');
      pyodide.runPython(await response.text());
      debug('Python/OpenCV ready', `Python ${pyodide.runPython('import sys; sys.version.split()[0]')} · OpenCV ${pyodide.runPython('import cv2; cv2.__version__')}`);
      return { pyodide, processorClass: pyodide.globals.get('AlignedProjection') };
    })().catch(error => { alignmentRuntimePromise = null; throw error; });
  }
  return alignmentRuntimePromise;
}

function debug(message, details = '') {
  const line = `[${new Date().toISOString().slice(11, 19)}] ${message}${details ? `\n  ${details}` : ''}`;
  debugLog.textContent = `${debugLog.textContent === 'Waiting for a processing run.' ? '' : `${debugLog.textContent}\n`}${line}`;
  console.debug('[Bird Projection]', message, details);
}

function buildProjectionVariants() {
  const variants = [{ step: 1, offset: 0, title: 'FULL PROJECTION', label: '' }];
  if (document.querySelector('#every-2').checked) for (let offset = 0; offset < 2; offset += 1) variants.push({ step: 2, offset, title: 'EVERY 2ND FRAME', label: String.fromCharCode(65 + offset) });
  if (document.querySelector('#every-3').checked) for (let offset = 0; offset < 3; offset += 1) variants.push({ step: 3, offset, title: 'EVERY 3RD FRAME', label: String.fromCharCode(65 + offset) });
  document.querySelectorAll('.extra-step:checked').forEach(input => {
    const step = Number(input.dataset.step);
    for (let offset = 0; offset < step; offset += 1) variants.push({ step, offset, title: `EVERY ${step}TH FRAME`, label: String.fromCharCode(65 + offset) });
  });
  variants.forEach((variant, index) => { variant.key = `${variant.step}:${variant.offset}:${index}`; });
  return variants;
}

function traceConfigKey() {
  return JSON.stringify({
    file: selectedFile ? [selectedFile.name, selectedFile.size, selectedFile.lastModified] : null,
    range: [limitTimeRangeToggle.checked, rangeStartInput.value, rangeEndInput.value],
    detectScale: document.querySelector('#detect-scale').value,
    transform: document.querySelector('#transform-model').value,
    skyMask: document.querySelector('#mask-sky').checked,
    matchingArea: customMatchAreaToggle.checked ? matchAreaSelection : null,
    stabilizedOutputs: stabilizationToggle.checked,
    maximumOutput: document.querySelector('#both-projections').checked,
    variants: buildProjectionVariants().map(({ key, step, offset }) => ({ key, step, offset })),
    background: traceBackgroundMode.value,
    sampleCount: traceSampleCount.value,
    traceScanSize: traceDetectionScale.value,
    sensitivity: traceSensitivity.value,
  });
}

function updateGenerateButton() {
  if (traceCompositeToggle.checked) {
    const count = selectedTraceIds.size;
    generateButton.disabled = !selectedFile || !traceReviewProcessor || count === 0 || traceAnalysisRunning;
    generateButton.textContent = count ? `Generate projections + ${count} selected trace${count === 1 ? '' : 's'}` : 'Select traces to generate';
  } else {
    generateButton.disabled = !selectedFile;
    generateButton.textContent = 'Generate projection';
  }
}

function invalidateTraceReview() {
  if (traceAnalysisRunning) return;
  traceReviewProcessor?.destroy?.();
  traceReviewFrameRequest += 1;
  traceReviewInput?.dispose?.();
  traceReviewProcessor = null;
  traceReviewInput = null;
  traceReviewSink = null;
  traceReviewRecords = [];
  traceReviewGroups = [];
  selectedTraceIds = new Set();
  traceReviewBackground = null;
  traceReviewOverlay = null;
  traceReviewFrameTimestamps = [];
  traceReviewScanCanvas = null;
  traceReviewFrameSlider.disabled = true;
  traceReviewFrameSlider.max = '0';
  traceReviewFrameLabel.textContent = '—';
  traceReviewConfigKey = null;
  traceReview.hidden = true;
  traceList.replaceChildren();
  if (traceCompositeToggle.checked) {
    traceReviewStatus.textContent = selectedFile ? 'Settings changed. Find traces again to review this video.' : 'Choose a video first.';
  }
  updateGenerateButton();
}

function setTraceAnalysisLock(locked) {
  const controls = [
    fileInput, traceCompositeToggle, traceBackgroundMode, traceSampleCount, traceDetectionScale, traceSensitivity,
    limitTimeRangeToggle, rangeStartInput, rangeEndInput, stabilizationToggle,
    customMatchAreaToggle, openMatchAreaPickerButton, document.querySelector('#clear-match-area'),
    document.querySelector('#detect-scale'), document.querySelector('#transform-model'), document.querySelector('#mask-sky'),
    document.querySelector('#both-projections'), document.querySelector('#every-2'), document.querySelector('#every-3'),
    ...document.querySelectorAll('.extra-step'),
  ];
  if (locked) {
    traceLockedControlStates = new Map(controls.map(control => [control, control.disabled]));
    controls.forEach(control => { control.disabled = true; });
  } else if (traceLockedControlStates) {
    traceLockedControlStates.forEach((wasDisabled, control) => { control.disabled = wasDisabled; });
    traceLockedControlStates = null;
  }
}

function visibleTraceRecords() {
  return filteredTraceRecords().slice(0, traceVisibleLimit);
}

function filteredTraceRecords() {
  const minimum = Number(traceQualityFilter.value);
  return traceReviewGroups.filter(trace => trace.smoothness >= minimum);
}

function traceColour(traceId) {
  const value = String(traceId).split('').reduce((hash, character) => (hash * 31 + character.charCodeAt(0)) >>> 0, 0);
  return `hsl(${(value * 137.508) % 360} 82% 48%)`;
}

function makeTraceGroup(members, id = `group-${nextTraceGroupId++}`) {
  const detections = members.reduce((total, trace) => total + trace.detections, 0);
  const weight = Math.max(1, detections);
  return {
    id,
    traceIds: members.map(trace => trace.id),
    segments: members.map(trace => trace.points),
    detections,
    smoothness: Math.round(members.reduce((total, trace) => total + trace.smoothness * trace.detections, 0) / weight),
    pathLength: members.reduce((total, trace) => total + trace.pathLength, 0),
    startSeconds: Math.min(...members.map(trace => trace.startSeconds)),
    endSeconds: Math.max(...members.map(trace => trace.endSeconds)),
  };
}

function rawTraceGroup(trace) {
  return makeTraceGroup([trace], `trace-${trace.id}`);
}

function renderTraceReviewCanvas() {
  if (!traceReviewBackground) return;
  const context = traceReviewCanvas.getContext('2d');
  context.putImageData(traceReviewBackground, 0, 0);
  if (traceReviewOverlay && traceReviewScanCanvas) {
    const overlayCanvas = document.createElement('canvas');
    overlayCanvas.width = traceReviewScanCanvas.width;
    overlayCanvas.height = traceReviewScanCanvas.height;
    overlayCanvas.getContext('2d').putImageData(traceReviewOverlay, 0, 0);
    context.drawImage(overlayCanvas, 0, 0, traceReviewCanvas.width, traceReviewCanvas.height);
  }
  const visibleIds = new Set(visibleTraceRecords().map(trace => trace.id));
  for (const trace of traceReviewGroups) {
    if (!visibleIds.has(trace.id)) continue;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.lineWidth = selectedTraceIds.has(trace.id) ? 3.5 : 2;
    context.globalAlpha = selectedTraceIds.has(trace.id) ? 1 : 0.48;
    context.strokeStyle = traceColour(trace.id);
    context.fillStyle = traceColour(trace.id);
    for (const points of trace.segments) {
      if (!points.length) continue;
      if (points.length === 1) {
        context.beginPath();
        context.arc(points[0][0] * traceReviewCanvas.width, points[0][1] * traceReviewCanvas.height, 4, 0, Math.PI * 2);
        context.fill();
        continue;
      }
      context.beginPath();
      points.forEach(([x, y], index) => {
        const canvasX = x * traceReviewCanvas.width;
        const canvasY = y * traceReviewCanvas.height;
        if (index === 0) context.moveTo(canvasX, canvasY);
        else context.lineTo(canvasX, canvasY);
      });
      context.stroke();
    }
  }
  context.globalAlpha = 1;
}

function updateTraceReview() {
  traceQualityValue.textContent = traceQualityFilter.value;
  const filtered = filteredTraceRecords();
  const visible = visibleTraceRecords();
  traceList.replaceChildren();
  if (!traceReviewRecords.length) {
    traceList.textContent = 'No changed regions were found. Try a higher sensitivity or a shorter section with visible movement.';
  } else if (!visible.length) {
    traceList.textContent = 'No candidates meet this ranking filter. Lower it to inspect more paths.';
  } else {
    for (const trace of visible) {
      const row = document.createElement('label');
      row.className = 'trace-row';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = selectedTraceIds.has(trace.id);
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) selectedTraceIds.add(trace.id);
        else selectedTraceIds.delete(trace.id);
        updateTraceReview();
      });
      const swatch = document.createElement('span');
      swatch.className = 'trace-swatch';
      swatch.style.backgroundColor = traceColour(trace.id);
      const description = document.createElement('span');
      description.textContent = `${trace.traceIds.length > 1 ? 'Merged group' : 'Candidate'} · ${trace.detections} detections · rank ${trace.smoothness} · ${trace.startSeconds.toFixed(1)}–${trace.endSeconds.toFixed(1)} s · ${Math.round(trace.pathLength)} px`;
      row.append(checkbox, swatch, description);
      traceList.append(row);
    }
  }
  const selectedGroups = traceReviewGroups.filter(trace => selectedTraceIds.has(trace.id));
  showMoreTracesButton.hidden = filtered.length <= visible.length;
  if (!showMoreTracesButton.hidden) {
    showMoreTracesButton.textContent = `Show ${Math.min(100, filtered.length - visible.length)} more of ${filtered.length} candidates`;
  }
  mergeSelectedTracesButton.disabled = selectedGroups.length < 2;
  splitSelectedTracesButton.disabled = selectedGroups.length !== 1 || selectedGroups[0].traceIds.length < 2;
  traceSelectionStatus.textContent = `${selectedTraceIds.size} candidate group${selectedTraceIds.size === 1 ? '' : 's'} selected. Click a path or row to select; merge fragmented paths that belong to one flight.`;
  renderTraceReviewCanvas();
  updateGenerateButton();
}

function pointToSegmentDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

traceReviewCanvas.addEventListener('click', event => {
  if (!traceReviewBackground) return;
  const bounds = traceReviewCanvas.getBoundingClientRect();
  const x = (event.clientX - bounds.left) / bounds.width;
  const y = (event.clientY - bounds.top) / bounds.height;
  const frameIndex = Number(traceReviewFrameSlider.value);
  const detectedTraceId = Number(traceReviewProcessor?.get_trace_candidate_at(frameIndex, x, y) ?? -1);
  if (detectedTraceId > 0) {
    const detectedGroup = traceReviewGroups.find(trace => trace.traceIds.includes(detectedTraceId));
    if (detectedGroup) {
      const groupIndex = traceReviewGroups.indexOf(detectedGroup);
      traceVisibleLimit = Math.max(traceVisibleLimit, groupIndex + 1);
      if (detectedGroup.smoothness < Number(traceQualityFilter.value)) {
        traceQualityFilter.value = String(detectedGroup.smoothness);
      }
      if (selectedTraceIds.has(detectedGroup.id)) selectedTraceIds.delete(detectedGroup.id);
      else selectedTraceIds.add(detectedGroup.id);
      updateTraceReview();
      return;
    }
  }
  let closest = null;
  let closestDistance = 12 / Math.max(1, traceReviewCanvas.width);
  for (const trace of visibleTraceRecords()) {
    for (const points of trace.segments) {
      if (points.length === 1) {
        const distance = Math.hypot(x - points[0][0], y - points[0][1]);
        if (distance < closestDistance) { closestDistance = distance; closest = trace; }
      }
      for (let index = 1; index < points.length; index += 1) {
        const [ax, ay] = points[index - 1];
        const [bx, by] = points[index];
        const distance = pointToSegmentDistance(x, y, ax, ay, bx, by);
        if (distance < closestDistance) { closestDistance = distance; closest = trace; }
      }
    }
  }
  if (!closest) return;
  if (selectedTraceIds.has(closest.id)) selectedTraceIds.delete(closest.id);
  else selectedTraceIds.add(closest.id);
  updateTraceReview();
});

mergeSelectedTracesButton.addEventListener('click', () => {
  const selected = traceReviewGroups.filter(trace => selectedTraceIds.has(trace.id));
  if (selected.length < 2) return;
  const memberIds = new Set(selected.flatMap(trace => trace.traceIds));
  const members = traceReviewRecords.filter(trace => memberIds.has(trace.id));
  const merged = makeTraceGroup(members);
  traceReviewGroups = traceReviewGroups.filter(trace => !selectedTraceIds.has(trace.id));
  traceReviewGroups.unshift(merged);
  selectedTraceIds = new Set([merged.id]);
  traceQualityFilter.value = String(Math.min(Number(traceQualityFilter.value), merged.smoothness));
  updateTraceReview();
});

splitSelectedTracesButton.addEventListener('click', () => {
  const selected = traceReviewGroups.find(trace => selectedTraceIds.has(trace.id));
  if (!selected || selected.traceIds.length < 2) return;
  const splitGroups = traceReviewRecords.filter(trace => selected.traceIds.includes(trace.id)).map(rawTraceGroup);
  traceReviewGroups = splitGroups.concat(traceReviewGroups.filter(trace => trace.id !== selected.id));
  selectedTraceIds = new Set(splitGroups.map(trace => trace.id));
  if (splitGroups.length) {
    traceQualityFilter.value = String(Math.min(Number(traceQualityFilter.value), ...splitGroups.map(trace => trace.smoothness)));
  }
  updateTraceReview();
});

async function updateTraceReviewFrame() {
  if (!traceReviewSink || !traceReviewProcessor || !traceReviewScanCanvas || !traceReviewFrameTimestamps.length) return;
  const frameIndex = Number(traceReviewFrameSlider.value);
  const seconds = traceReviewFrameTimestamps[frameIndex];
  const requestId = ++traceReviewFrameRequest;
  traceReviewFrameLabel.textContent = `frame ${frameIndex + 1}/${traceReviewFrameTimestamps.length} · ${seconds.toFixed(2)} s`;
  let sample = null;
  let overlayProxy = null;
  try {
    sample = await traceReviewSink.getSample(traceReviewTrackStart + seconds);
    if (!sample || requestId !== traceReviewFrameRequest) return;
    const context = traceReviewScanCanvas.getContext('2d', { willReadFrequently: true });
    sample.draw(context, 0, 0, traceReviewScanCanvas.width, traceReviewScanCanvas.height);
    overlayProxy = traceReviewProcessor.get_trace_difference_overlay(
      context.getImageData(0, 0, traceReviewScanCanvas.width, traceReviewScanCanvas.height).data,
      frameIndex,
    );
    const bytes = overlayProxy.toJs();
    traceReviewOverlay = context.createImageData(traceReviewScanCanvas.width, traceReviewScanCanvas.height);
    traceReviewOverlay.data.set(bytes);
    renderTraceReviewCanvas();
  } catch (error) {
    if (requestId === traceReviewFrameRequest) {
      traceReviewFrameLabel.textContent = `Preview unavailable at ${seconds.toFixed(2)} s`;
      console.warn('Trace difference preview failed', error);
    }
  } finally {
    overlayProxy?.destroy?.();
    sample?.close?.();
  }
}

async function analyzeMotionTraces() {
  if (!selectedFile || traceAnalysisRunning) return;
  invalidateTraceReview();
  const requestedCount = Math.max(3, Math.min(15, Number(traceSampleCount.value) || 5));
  const cleanSampleCount = requestedCount % 2 ? requestedCount : Math.min(15, requestedCount + 1);
  traceSampleCount.value = String(cleanSampleCount);
  const analysisConfigKey = traceConfigKey();
  traceAnalysisRunning = true;
  setTraceAnalysisLock(true);
  updateGenerateButton();
  reviewMotionTracesButton.disabled = true;
  traceReviewStatus.textContent = 'Opening the video and preparing background alignment…';
  progressPanel.hidden = false;
  resultPanel.hidden = true;
  errorBox.hidden = true;
  let decodingInput = null;
  let sink = null;
  let firstSample = null;
  let processor = null;
  try {
    setProgress(0, 'Opening video decoder…');
    const { Input, BlobSource, ALL_FORMATS, VideoSampleSink } = await loadMediaRuntime();
    decodingInput = new Input({ formats: ALL_FORMATS, source: new BlobSource(selectedFile) });
    const track = await decodingInput.getPrimaryVideoTrack();
    if (!track) throw new Error('This file has no video track.');
    if (!await track.canDecode()) throw new Error('This browser cannot decode this video format with the frame-accurate decoder.');
    const width = await track.getDisplayWidth();
    const height = await track.getDisplayHeight();
    const trackStart = await track.getFirstTimestamp();
    const duration = (await track.computeDuration()) - trackStart;
    const useTimeRange = limitTimeRangeToggle.checked;
    const startSeconds = useTimeRange ? Number(rangeStartInput.value) : 0;
    const endSeconds = useTimeRange && rangeEndInput.value.trim() ? Number(rangeEndInput.value) : duration;
    if (!Number.isFinite(startSeconds) || !Number.isFinite(endSeconds) || startSeconds < 0 || endSeconds > duration || startSeconds >= endSeconds) {
      throw new Error(`Enter a valid time range between 0 and ${duration.toFixed(2)} seconds, with the end after the start.`);
    }
    const segmentStart = trackStart + startSeconds;
    const segmentEnd = trackStart + endSeconds;
    sink = new VideoSampleSink(track);
    const context = frameCanvas.getContext('2d', { willReadFrequently: true });
    frameCanvas.width = width;
    frameCanvas.height = height;
    const scanMaxDimension = Number(traceDetectionScale.value);
    const traceScale = scanMaxDimension === 0 ? 1 : Math.min(1, scanMaxDimension / Math.max(width, height));
    const traceScanCanvas = document.createElement('canvas');
    traceScanCanvas.width = Math.max(1, Math.round(width * traceScale));
    traceScanCanvas.height = Math.max(1, Math.round(height * traceScale));
    const traceScanContext = traceScanCanvas.getContext('2d', { willReadFrequently: true });
    const runtime = await loadAlignmentRuntime();
    const projectionVariants = buildProjectionVariants().map(({ key, step, offset }) => ({ key, step, offset }));
    processor = runtime.processorClass(
      width,
      height,
      Number(document.querySelector('#detect-scale').value),
      JSON.stringify(projectionVariants),
      document.querySelector('#both-projections').checked,
      document.querySelector('#mask-sky').checked,
      document.querySelector('#transform-model').value,
      customMatchAreaToggle.checked ? JSON.stringify(matchAreaSelection) : 'null',
    );
    setProgress(3, 'Loading the first aligned frame…');
    for await (const sample of sink.samples(segmentStart, segmentEnd)) {
      firstSample = sample;
      break;
    }
    if (!firstSample) throw new Error('Could not decode the first frame in this time range.');
    firstSample.draw(context, 0, 0, width, height);
    processor.initialize_trace_background(context.getImageData(0, 0, width, height).data, traceBackgroundMode.value, Number(traceSampleCount.value), Number(traceSensitivity.value), traceScale);
    firstSample.close();
    firstSample = null;

    if (traceBackgroundMode.value === 'median') {
      const samplePoolSize = Math.max(9, cleanSampleCount * 3);
      const seenTimestamps = new Set();
      for (let sampleIndex = 1; sampleIndex < samplePoolSize; sampleIndex += 1) {
        const timestamp = segmentStart + (segmentEnd - segmentStart) * sampleIndex / samplePoolSize;
        const sample = await sink.getSample(timestamp);
        if (!sample) continue;
        try {
          const sampleKey = Math.round(sample.timestamp * 1000);
          if (seenTimestamps.has(sampleKey)) continue;
          seenTimestamps.add(sampleKey);
          sample.draw(context, 0, 0, width, height);
          processor.collect_trace_background_sample(context.getImageData(0, 0, width, height).data);
        } finally {
          sample.close();
        }
        setProgress(3 + sampleIndex / samplePoolSize * 7, `Finding clean background samples (${sampleIndex}/${samplePoolSize - 1})…`);
      }
    }
    const cleanSampleCount = processor.finish_trace_background();
    traceReviewStatus.textContent = traceBackgroundMode.value === 'median'
      ? `Using the median of ${cleanSampleCount} low-change background frames. Scanning reduced-size motion regions…`
      : 'Using the first frame in the selected range as the background. Scanning reduced-size motion regions…';
    let frameIndex = 0;
    const frameTimestamps = [];
    for await (const sample of sink.samples(segmentStart, segmentEnd)) {
      try {
        frameTimestamps.push(sample.timestamp - trackStart);
        sample.draw(traceScanContext, 0, 0, traceScanCanvas.width, traceScanCanvas.height);
        const outcome = processor.analyze_trace_frame(
          traceScanContext.getImageData(0, 0, traceScanCanvas.width, traceScanCanvas.height).data,
          frameIndex,
        );
        if (frameIndex < 2) debug('Trace alignment estimate', `frame=${frameIndex + 1}\nresult=${outcome}`);
      } finally {
        sample.close();
      }
      frameIndex += 1;
      if (frameIndex % 3 === 0) {
        const progress = 10 + Math.max(0, Math.min(85, (sample.timestamp - segmentStart) / (segmentEnd - segmentStart) * 85));
        setProgress(progress, `Finding motion traces · decoded frame ${frameIndex}`);
        await new Promise(requestAnimationFrame);
      }
    }
    traceReviewRecords = JSON.parse(processor.get_trace_review_json());
    traceReviewRecords.forEach(trace => {
      trace.startSeconds = frameTimestamps[trace.startFrame] ?? startSeconds;
      trace.endSeconds = frameTimestamps[trace.endFrame] ?? endSeconds;
    });
    traceReviewGroups = traceReviewRecords.map(rawTraceGroup);
    nextTraceGroupId = 1;
    traceVisibleLimit = 100;
    const backgroundProxy = processor.get_trace_background_rgba();
    const backgroundBytes = backgroundProxy.toJs();
    const backgroundCanvas = document.createElement('canvas');
    backgroundCanvas.width = width;
    backgroundCanvas.height = height;
    const backgroundContext = backgroundCanvas.getContext('2d');
    const backgroundPixels = backgroundContext.createImageData(width, height);
    backgroundPixels.data.set(backgroundBytes);
    backgroundProxy.destroy();
    backgroundContext.putImageData(backgroundPixels, 0, 0);
    const displayScale = Math.min(1, 960 / width, 600 / height);
    traceReviewCanvas.width = Math.max(1, Math.round(width * displayScale));
    traceReviewCanvas.height = Math.max(1, Math.round(height * displayScale));
    const traceContext = traceReviewCanvas.getContext('2d', { willReadFrequently: true });
    traceContext.drawImage(backgroundCanvas, 0, 0, traceReviewCanvas.width, traceReviewCanvas.height);
    traceReviewBackground = traceContext.getImageData(0, 0, traceReviewCanvas.width, traceReviewCanvas.height);
    traceReviewProcessor = processor;
    processor = null;
    traceReviewInput = decodingInput;
    traceReviewSink = sink;
    traceReviewScanCanvas = traceScanCanvas;
    traceReviewFrameTimestamps = frameTimestamps;
    traceReviewTrackStart = trackStart;
    traceReviewFrameSlider.max = String(Math.max(0, frameTimestamps.length - 1));
    traceReviewFrameSlider.value = '0';
    traceReviewFrameSlider.disabled = frameTimestamps.length < 2;
    traceReviewOverlay = null;
    decodingInput = null;
    sink = null;
    traceReviewConfigKey = analysisConfigKey;
    selectedTraceIds = new Set();
    traceReview.hidden = false;
    traceReviewStatus.textContent = `${traceReviewRecords.length} candidate paths found across ${frameIndex} frames. Scrub the preview, then select or merge paths.`;
    updateTraceReview();
    await updateTraceReviewFrame();
    setProgress(100, `Trace review ready · ${traceReviewRecords.length} candidate paths found.`);
  } catch (error) {
    console.error(error);
    processor?.destroy?.();
    traceReviewStatus.textContent = `Trace analysis stopped: ${error?.message || error}`;
    errorBox.textContent = `Trace analysis stopped: ${error?.message || 'the video could not be analyzed.'}`;
    errorBox.hidden = false;
  } finally {
    firstSample?.close();
    await decodingInput?.dispose?.();
    traceAnalysisRunning = false;
    setTraceAnalysisLock(false);
    reviewMotionTracesButton.disabled = !selectedFile;
    progressPanel.hidden = true;
    updateGenerateButton();
  }
}

traceCompositeToggle.addEventListener('change', () => {
  traceControls.hidden = !traceCompositeToggle.checked;
  if (!traceCompositeToggle.checked) invalidateTraceReview();
  else traceReviewStatus.textContent = selectedFile ? 'Find and review traces before generating.' : 'Choose a video first.';
  updateGenerateButton();
});
traceBackgroundMode.addEventListener('change', () => {
  traceBackgroundSampleControls.hidden = traceBackgroundMode.value !== 'median';
  invalidateTraceReview();
});
traceSampleCount.addEventListener('input', invalidateTraceReview);
traceDetectionScale.addEventListener('change', invalidateTraceReview);
traceSensitivity.addEventListener('change', invalidateTraceReview);
traceQualityFilter.addEventListener('input', () => { traceVisibleLimit = 100; updateTraceReview(); });
reviewMotionTracesButton.addEventListener('click', analyzeMotionTraces);
['#detect-scale', '#transform-model', '#mask-sky', '#stabilize', '#both-projections', '#every-2', '#every-3']
  .forEach(selector => document.querySelector(selector).addEventListener('change', invalidateTraceReview));
document.querySelectorAll('.extra-step').forEach(input => input.addEventListener('change', invalidateTraceReview));
document.querySelector('#clear-selected-traces').addEventListener('click', () => {
  selectedTraceIds.clear();
  updateTraceReview();
});
traceReviewFrameSlider.addEventListener('input', updateTraceReviewFrame);
showMoreTracesButton.addEventListener('click', () => { traceVisibleLimit += 100; updateTraceReview(); });

fileInput.addEventListener('change', () => {
  invalidateTraceReview();
  selectedFile = fileInput.files?.[0] || null;
  fileName.textContent = selectedFile ? selectedFile.name : 'No video selected';
  reviewMotionTracesButton.disabled = !selectedFile;
  matchAreaSelection = null;
  matchAreaBaseImage = null;
  matchAreaDrag = null;
  matchAreaPicker.hidden = true;
  openMatchAreaPickerButton.disabled = !selectedFile;
  openMatchAreaPickerButton.textContent = 'Draw matching area on first frame';
  matchAreaStatus.textContent = selectedFile ? 'No lasso selected. Choose the first frame to draw one.' : 'Choose a video first.';
  trimPreviewVideo.pause();
  trimPreviewVideo.removeAttribute('src');
  trimPreviewVideo.load();
  if (trimPreviewUrl) URL.revokeObjectURL(trimPreviewUrl);
  trimPreviewUrl = null;
  trimRangePlaybackEnd = null;
  trimPreviewFailed = false;
  rangeStartInput.value = '0';
  rangeEndInput.value = '';
  setRangeStartButton.disabled = true;
  setRangeEndButton.disabled = true;
  previewSelectedRangeButton.disabled = true;
  if (selectedFile && limitTimeRangeToggle.checked) {
    trimPreviewUrl = URL.createObjectURL(selectedFile);
    trimPreviewVideo.src = trimPreviewUrl;
    trimPreviewVideo.load();
    trimPreviewStatus.textContent = 'Loading video preview…';
  } else {
    updateTrimPreviewStatus();
  }
  resultPanel.hidden = true;
  errorBox.hidden = true;
  traceReviewStatus.textContent = selectedFile ? 'Find and review traces before generating.' : 'Choose a video first.';
  updateGenerateButton();
});

function setProgress(value, detail) {
  const percent = Math.max(0, Math.min(100, Math.round(value)));
  progressBar.style.width = `${percent}%`;
  progressPercent.textContent = `${percent}%`;
  progressDetail.textContent = detail;
}

async function generateProjection() {
  if (!selectedFile) return;
  const useTraceComposite = traceCompositeToggle.checked;
  if (useTraceComposite && (!traceReviewProcessor || selectedTraceIds.size === 0 || traceReviewConfigKey !== traceConfigKey())) {
    errorBox.textContent = 'Review the current settings and select at least one trace before generating.';
    errorBox.hidden = false;
    return;
  }
  errorBox.hidden = true; resultPanel.hidden = true; previewPanel.hidden = true; progressPanel.hidden = false; generateButton.disabled = true; fileInput.disabled = true;
  outputUrls.forEach(URL.revokeObjectURL); outputUrls = []; resultImages.replaceChildren();
  if (previewUrl) URL.revokeObjectURL(previewUrl); previewUrl = null;
  let alignmentProcessor = null;
  let alignmentClass = null;
  let decodingInput = null;
  try {
    setProgress(0, 'Opening video decoder…');
    const { Input, BlobSource, ALL_FORMATS, VideoSampleSink } = await loadMediaRuntime();
    decodingInput = new Input({ formats: ALL_FORMATS, source: new BlobSource(selectedFile) });
    const videoTrack = await decodingInput.getPrimaryVideoTrack();
    if (!videoTrack) throw new Error('This file has no video track.');
    if (!await videoTrack.canDecode()) throw new Error('This browser cannot decode this video format with the frame-accurate decoder.');
    const width = await videoTrack.getDisplayWidth();
    const height = await videoTrack.getDisplayHeight();
    const trackStart = await videoTrack.getFirstTimestamp();
    const trackEnd = await videoTrack.computeDuration();
    const duration = trackEnd - trackStart;
    if (!width || !height || !Number.isFinite(duration) || duration <= 0) throw new Error('This video has no usable picture data.');
    const useTimeRange = limitTimeRangeToggle.checked;
    const stabilize = stabilizationToggle.checked;
    const useCustomMatchArea = customMatchAreaToggle.checked;
    if (useCustomMatchArea && !stabilize) throw new Error('Turn on background alignment before using a custom matching area.');
    if (useCustomMatchArea && !matchAreaSelection) throw new Error('Select a custom matching area, or turn off that beta option.');
    const rangeStartSeconds = useTimeRange ? Number(rangeStartInput.value) : 0;
    const rangeEndSeconds = useTimeRange && rangeEndInput.value.trim() !== '' ? Number(rangeEndInput.value) : duration;
    if (!Number.isFinite(rangeStartSeconds) || !Number.isFinite(rangeEndSeconds) || rangeStartSeconds < 0 || rangeEndSeconds > duration || rangeStartSeconds >= rangeEndSeconds) {
      throw new Error(`Enter a valid time range between 0 and ${duration.toFixed(2)} seconds, with the end after the start.`);
    }
    const segmentStart = trackStart + rangeStartSeconds;
    const segmentEnd = trackStart + rangeEndSeconds;
    const sink = new VideoSampleSink(videoTrack);
    debugLog.textContent = '';
    debug('Metadata loaded', `file=${selectedFile.name}\nvideo=${width}x${height}\ntrackStart=${trackStart.toFixed(3)} s\ntrackEnd=${trackEnd.toFixed(3)} s\nduration=${duration.toFixed(3)} s`);
    frameCanvas.width = width; frameCanvas.height = height;
    const context = frameCanvas.getContext('2d', { willReadFrequently: true });
    const createMaximum = document.querySelector('#both-projections').checked;
    const includeColorProjection = document.querySelector('#color-projections').checked;
    const transformModel = document.querySelector('#transform-model').value;
    const variants = buildProjectionVariants();
    variants.forEach((v, i) => {
      v.minimum = stabilize ? null : new Uint8Array(width * height * 3);
      v.maximum = createMaximum && !stabilize ? new Uint8Array(width * height * 3) : null;
      v.first = true;
    });
    if (stabilize || useTraceComposite) {
      setProgress(0, 'Loading Python and OpenCV…');
      const runtime = await loadAlignmentRuntime();
      alignmentClass = runtime.processorClass;
      if (useTraceComposite) {
        alignmentProcessor = traceReviewProcessor;
        const selectedRawTraceIds = traceReviewGroups
          .filter(group => selectedTraceIds.has(group.id))
          .flatMap(group => group.traceIds);
        alignmentProcessor.set_selected_traces(JSON.stringify([...new Set(selectedRawTraceIds)]));
        alignmentProcessor.reset_alignment_counts();
      } else {
        const variantConfig = variants.map(v => ({ key: v.key, step: v.step, offset: v.offset }));
        alignmentProcessor = alignmentClass(width, height, Number(document.querySelector('#detect-scale').value), JSON.stringify(variantConfig), createMaximum, document.querySelector('#mask-sky').checked, transformModel, useCustomMatchArea ? JSON.stringify(matchAreaSelection) : 'null');
      }
    }
    const livePreview = document.querySelector('#live-preview').checked;
    let lastPreviewAt = 0;
    const displayScale=Math.min(1,480/width,320/height);
    const previewCanvas = livePreview ? document.createElement('canvas') : null;
    if (previewCanvas) { previewCanvas.width=Math.max(1,Math.round(width*displayScale)); previewCanvas.height=Math.max(1,Math.round(height*displayScale)); previewPanel.hidden=false; }
    debug('Frame plan', `sequential decoded samples in presentation order\ncanvas=${frameCanvas.width}x${frameCanvas.height}\nrange=${rangeStartSeconds.toFixed(3)}–${rangeEndSeconds.toFixed(3)} s\nalignment=${stabilize ? 'ORB + RANSAC to first frame' : 'off'}${useCustomMatchArea ? '\nmatching area=custom lasso' : ''}`);
    setProgress(0, `Preparing ${width} × ${height} image…`);
    let index = 0;
    const sampleIterator = useTimeRange ? sink.samples(segmentStart, segmentEnd) : sink.samples();
    for await (const sample of sampleIterator) {
      const sampleTimestamp = sample.timestamp;
      try {
        sample.draw(context, 0, 0, width, height);
        const source = context.getImageData(0, 0, width, height).data;
        if (stabilize) {
          const outcome = alignmentProcessor.process_frame(source, index, useTraceComposite);
          if (index < 3) debug('Alignment estimate', `frame=${index + 1}\nresult=${outcome}`);
          variants.forEach(v => { if (index >= v.offset && (index-v.offset)%v.step===0) v.first=false; });
        } else {
          if (useTraceComposite) alignmentProcessor.process_trace_frame(source, index);
          for (const v of variants) {
            if (index < v.offset || (index - v.offset) % v.step !== 0) continue;
            if (v.first) {
              for (let p = 0, q = 0; q < v.minimum.length; p += 4, q += 3) {
                v.minimum[q] = source[p];
                v.minimum[q + 1] = source[p + 1];
                v.minimum[q + 2] = source[p + 2];
                if (createMaximum) {
                  v.maximum[q] = source[p];
                  v.maximum[q + 1] = source[p + 1];
                  v.maximum[q + 2] = source[p + 2];
                }
              }
              v.first = false;
              continue;
            }
            for (let p = 0, q = 0; q < v.minimum.length; p += 4, q += 3) {
              v.minimum[q] = Math.min(v.minimum[q], source[p]);
              v.minimum[q + 1] = Math.min(v.minimum[q + 1], source[p + 1]);
              v.minimum[q + 2] = Math.min(v.minimum[q + 2], source[p + 2]);
              if (createMaximum) {
                v.maximum[q] = Math.max(v.maximum[q], source[p]);
                v.maximum[q + 1] = Math.max(v.maximum[q + 1], source[p + 1]);
                v.maximum[q + 2] = Math.max(v.maximum[q + 2], source[p + 2]);
              }
            }
          }
        }
      } finally {
        sample.close();
      }
      const now=performance.now();
      if (livePreview && !variants[0].first && now-lastPreviewAt>=10000) {
        const previewContext=previewCanvas.getContext('2d'); let image;
        if (stabilize) {
          const previewPixels = alignmentProcessor.get_preview(variants[0].key, previewCanvas.width, previewCanvas.height);
          image = previewContext.createImageData(previewCanvas.width, previewCanvas.height);
          image.data.set(previewPixels.toJs());
          previewPixels.destroy();
        } else {
          image=previewContext.createImageData(previewCanvas.width,previewCanvas.height); const minimum=variants[0].minimum;
          for(let y=0;y<previewCanvas.height;y++)for(let x=0;x<previewCanvas.width;x++){const source=(Math.floor(y/displayScale)*width+Math.floor(x/displayScale))*3;const p=(y*previewCanvas.width+x)*4;const gray=Math.floor(.299*minimum[source]+.587*minimum[source+1]+.114*minimum[source+2]);image.data[p]=image.data[p+1]=image.data[p+2]=gray;image.data[p+3]=255;}
        }
        previewContext.putImageData(image,0,0);
        previewFrame.textContent=`Decoded frame ${index+1} at ${(sampleTimestamp-trackStart).toFixed(2)} s`;
        previewCanvas.toBlob(blob=>{if(blob){if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=URL.createObjectURL(blob);previewImage.src=previewUrl;}},'image/jpeg',0.82);
        lastPreviewAt=now;
      }
      index += 1;
      if (index % 2 === 0) {
        const percent = Math.max(0, Math.min(99, (sampleTimestamp - segmentStart) / (segmentEnd - segmentStart) * 100));
        setProgress(percent, `Decoded source frame ${index}`);
        await new Promise(requestAnimationFrame);
      }
    }
    debug('Frame processing complete', `decodedSourceFrames=${index}${stabilize ? `\naligned=${alignmentProcessor.aligned_count}\nunmatched=${alignmentProcessor.unmatched_count}` : ''}`);
    if (variants.some(v=>v.first)) throw new Error('Not enough non-empty video frames were decoded.');
    const projectionKinds = createMaximum ? ['minimum', 'maximum'] : ['minimum'];
    const outputVariants = variants.flatMap(v => projectionKinds.flatMap(projectionKind => {
      const title = createMaximum ? `${v.title} — ${projectionKind.toUpperCase()}` : v.title;
      const base = { ...v, projectionKind, title };
      return includeColorProjection ? [base, { ...base, title: `${title} — COLOUR`, color: true }] : [base];
    }));
    setProgress(99, `Building ${outputVariants.length} projection images…`);
    for (const v of outputVariants) {
      let output;
      let outputWidth = width;
      let outputHeight = height;
      if (stabilize) {
        const outputPixels = alignmentProcessor.get_result(v.key, Boolean(v.color), v.projectionKind);
        output = context.createImageData(outputWidth, outputHeight);
        output.data.set(outputPixels.toJs());
        outputPixels.destroy();
      } else {
        const projection = v.projectionKind === 'maximum' ? v.maximum : v.minimum;
        output=context.createImageData(width,height);
        for(let p=0,q=0;q<projection.length;p+=4,q+=3){if(v.color){output.data[p]=projection[q];output.data[p+1]=projection[q+1];output.data[p+2]=projection[q+2];}else{const gray=Math.floor(.299*projection[q]+.587*projection[q+1]+.114*projection[q+2]);output.data[p]=output.data[p+1]=output.data[p+2]=gray;}output.data[p+3]=255;}
      }
      if (frameCanvas.width !== outputWidth || frameCanvas.height !== outputHeight) { frameCanvas.width=outputWidth; frameCanvas.height=outputHeight; }
      context.putImageData(output,0,0); const blob=await new Promise(resolve=>frameCanvas.toBlob(resolve,'image/png')); const url=URL.createObjectURL(blob); outputUrls.push(url);
      if (!v.label) resultSize.textContent=`${outputWidth} × ${outputHeight}`;
      let group=resultImages.querySelector(`[data-group="${v.title}"]`);
      if(!group){group=document.createElement('section');group.dataset.group=v.title;group.className='projection-group';const heading=document.createElement('h3');heading.textContent=v.title;group.append(heading);resultImages.append(group);}
      const article=document.createElement('article'); if(v.label){const label=document.createElement('h4');label.textContent=`Image ${v.label}`;article.append(label);}
      const wrap=document.createElement('div');wrap.className='image-wrap';const img=document.createElement('img');img.src=url;img.width=outputWidth;img.height=outputHeight;img.alt=`${v.title}${v.label?` ${v.label}`:''} ${v.projectionKind}-intensity projection`;wrap.append(img);article.append(wrap);
      const save=document.createElement('button');save.className='secondary save-image';save.textContent='Save image';save.addEventListener('click',()=>{const a=document.createElement('a');a.href=url;const modeSuffix=createMaximum?`-${v.projectionKind}`:'';a.download=`projection-${v.step}-offset-${v.offset}${modeSuffix}${v.color?'-colour':''}.png`;a.click();});article.append(save);group.append(article);
      setProgress(99, `Built ${resultImages.querySelectorAll('article').length} of ${outputVariants.length} projection images…`);
    }
    if (useTraceComposite) {
      const traceGroup = document.createElement('section');
      traceGroup.className = 'projection-group';
      traceGroup.dataset.group = 'SELECTED MOTION TRACES';
      const traceHeading = document.createElement('h3');
      traceHeading.textContent = 'SELECTED MOTION TRACES';
      traceGroup.append(traceHeading);
      const traceModes = includeColorProjection ? [{ color: false, suffix: 'mono' }, { color: true, suffix: 'colour' }] : [{ color: false, suffix: 'mono' }];
      for (const traceMode of traceModes) {
        const tracePixels = alignmentProcessor.get_trace_composite(traceMode.color);
        const traceImage = context.createImageData(width, height);
        traceImage.data.set(tracePixels.toJs());
        tracePixels.destroy();
        frameCanvas.width = width;
        frameCanvas.height = height;
        context.putImageData(traceImage, 0, 0);
        const blob = await new Promise(resolve => frameCanvas.toBlob(resolve, 'image/png'));
        const url = URL.createObjectURL(blob);
        outputUrls.push(url);
        const article = document.createElement('article');
        if (traceModes.length > 1) {
          const label = document.createElement('h4');
          label.textContent = traceMode.color ? 'Colour copy' : 'Grayscale copy';
          article.append(label);
        }
        const wrap = document.createElement('div');
        wrap.className = 'image-wrap';
        const image = document.createElement('img');
        image.src = url;
        image.width = width;
        image.height = height;
        image.alt = `Selected motion traces composited on the ${traceBackgroundMode.value === 'first' ? 'selected-range first-frame' : 'median'} background`;
        wrap.append(image);
        article.append(wrap);
        const save = document.createElement('button');
        save.className = 'secondary save-image';
        save.textContent = 'Save image';
        save.addEventListener('click', () => {
          const anchor = document.createElement('a');
          anchor.href = url;
          anchor.download = `projection-selected-motion-traces-${traceMode.suffix}.png`;
          anchor.click();
        });
        article.append(save);
        traceGroup.append(article);
      }
      resultImages.append(traceGroup);
    }
    const transformLabel = transformModel === 'rigid' ? 'Rigid transform' : 'Uniform-scale transform';
    const rangeSummary = useTimeRange ? ` from ${rangeStartSeconds.toFixed(2)} to ${rangeEndSeconds.toFixed(2)} seconds` : '';
    const matchingAreaSummary = useCustomMatchArea ? ' Feature matching used the selected lasso polygon.' : '';
    const projectionSummary = createMaximum ? ' Minimum and maximum projections were both created.' : '';
    const traceSummary = useTraceComposite ? ` ${selectedTraceIds.size} selected motion traces were copied onto the ${traceBackgroundMode.value === 'first' ? 'selected-range first-frame' : 'median clean-frame'} background.` : '';
    resultSummary.textContent = stabilize
      ? `Full projection includes all ${index} decoded frames${rangeSummary}. ${transformLabel} was applied to ${alignmentProcessor.aligned_count} frames; the reference frame and ${alignmentProcessor.unmatched_count} unmatched frames were included without a warp.${matchingAreaSummary}${projectionSummary}${traceSummary}`
      : `Full projection includes all ${index} decoded frames${rangeSummary}.${projectionSummary}${traceSummary}`;
    resultPanel.hidden=false; previewPanel.hidden=true;
    setProgress(100, `Projections ready. Processed all ${index} decoded source frames${stabilize ? `; aligned ${alignmentProcessor.aligned_count}, left ${alignmentProcessor.unmatched_count} unwarped` : ''}.`);
  } catch (error) { console.error(error); debug('ERROR', `${error?.name || 'Error'}: ${error?.message || error}`); errorBox.textContent = `Processing stopped: ${error?.message || 'the video could not be decoded.'}`; errorBox.hidden = false; }
  finally {
    if (!useTraceComposite) alignmentProcessor?.destroy();
    await decodingInput?.dispose?.();
    progressPanel.hidden = true;
    fileInput.disabled = false;
    updateGenerateButton();
  }
}

generateButton.addEventListener('click', generateProjection);
