const BUILD_ID = 'P4V14';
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
const differenceViewerToggle = document.querySelector('#enable-frame-difference-viewer');
const differenceViewerControls = document.querySelector('#frame-difference-controls');
const loadFrameDifferencesButton = document.querySelector('#load-frame-differences');
const frameDifferenceStatus = document.querySelector('#frame-difference-status');
const frameDifferenceViewer = document.querySelector('#frame-difference-viewer');
const frameDifferenceCanvas = document.querySelector('#frame-difference-canvas');
const frameDifferenceSlider = document.querySelector('#frame-difference-slider');
const frameDifferenceLabel = document.querySelector('#frame-difference-label');
const previousFrameDifferenceButton = document.querySelector('#previous-frame-difference');
const nextFrameDifferenceButton = document.querySelector('#next-frame-difference');
const thresholdedSilhouetteToggle = document.querySelector('#enable-thresholded-silhouette');
const thresholdedSilhouetteControls = document.querySelector('#thresholded-silhouette-controls');
const silhouetteThresholdInput = document.querySelector('#silhouette-threshold');
const silhouetteThresholdValue = document.querySelector('#silhouette-threshold-value');
const silhouetteMonochromeToggle = document.querySelector('#silhouette-monochrome');
const buildSilhouetteCompositeButton = document.querySelector('#build-silhouette-composite');
const silhouetteCompositeStatus = document.querySelector('#silhouette-composite-status');
const silhouetteCompositeResult = document.querySelector('#silhouette-composite-result');
const silhouetteCompositeCanvas = document.querySelector('#silhouette-composite-canvas');
const saveSilhouetteCompositeButton = document.querySelector('#save-silhouette-composite');
const analyzeSilhouetteThresholdCurveButton = document.querySelector('#analyze-silhouette-threshold-curve');
const thresholdCurvePanel = document.querySelector('#silhouette-threshold-curve-panel');
const thresholdCurveCanvas = document.querySelector('#silhouette-threshold-curve');
const thresholdCurveStatus = document.querySelector('#silhouette-threshold-curve-status');
const thresholdCurveReadout = document.querySelector('#silhouette-threshold-curve-readout');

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
let differenceViewerInput = null;
let differenceViewerSink = null;
let differenceFrameTimestamps = [];
let differenceVideoTrackStart = 0;
let differenceFrameRequest = 0;
let differenceListRequest = 0;
let differenceListLoading = false;
let differenceSegmentStart = 0;
let differenceSegmentEnd = 0;
let differenceFrameSourceWidth = 0;
let differenceFrameSourceHeight = 0;
let silhouetteBuildRequest = 0;
let thresholdCurveRequest = 0;
let thresholdCurveCounts = null;
let thresholdCurveLoading = false;
let thresholdCurveDragPointer = null;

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

stabilizationToggle.addEventListener('change', updateAlignmentOptions);
updateAlignmentOptions();

customMatchAreaToggle.addEventListener('change', () => {
  customMatchControls.hidden = !customMatchAreaToggle.checked;
  if (customMatchAreaToggle.checked && !matchAreaSelection) {
    matchAreaStatus.textContent = selectedFile ? 'Open the first frame and trace a lasso around a matching area.' : 'Choose a video first.';
  }
  if (!customMatchAreaToggle.checked) matchAreaPicker.hidden = true;
});

limitTimeRangeToggle.addEventListener('change', () => {
  resetFrameDifferenceViewer();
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
rangeStartInput.addEventListener('input', () => { trimRangePlaybackEnd = null; updateTrimPreviewStatus(); resetFrameDifferenceViewer(); });
rangeEndInput.addEventListener('input', () => { trimRangePlaybackEnd = null; updateTrimPreviewStatus(); resetFrameDifferenceViewer(); });
setRangeStartButton.addEventListener('click', () => {
  trimRangePlaybackEnd = null;
  rangeStartInput.value = trimPreviewVideo.currentTime.toFixed(2);
  updateTrimPreviewStatus();
  resetFrameDifferenceViewer();
});
setRangeEndButton.addEventListener('click', () => {
  trimRangePlaybackEnd = null;
  rangeEndInput.value = trimPreviewVideo.currentTime.toFixed(2);
  updateTrimPreviewStatus();
  resetFrameDifferenceViewer();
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

function updateGenerateButton() {
  generateButton.disabled = !selectedFile;
  generateButton.textContent = 'Generate projection';
}

function resetFrameDifferenceViewer() {
  differenceListRequest += 1;
  differenceFrameRequest += 1;
  silhouetteBuildRequest += 1;
  thresholdCurveRequest += 1;
  differenceListLoading = false;
  thresholdCurveLoading = false;
  differenceViewerInput?.dispose?.();
  differenceViewerInput = null;
  differenceViewerSink = null;
  differenceFrameTimestamps = [];
  frameDifferenceViewer.hidden = true;
  frameDifferenceSlider.disabled = true;
  frameDifferenceSlider.max = '0';
  frameDifferenceSlider.value = '0';
  frameDifferenceLabel.textContent = '—';
  previousFrameDifferenceButton.disabled = true;
  nextFrameDifferenceButton.disabled = true;
  loadFrameDifferencesButton.disabled = !selectedFile;
  buildSilhouetteCompositeButton.disabled = true;
  analyzeSilhouetteThresholdCurveButton.disabled = true;
  thresholdCurveCounts = null;
  thresholdCurvePanel.hidden = true;
  silhouetteThresholdInput.disabled = false;
  thresholdCurveStatus.textContent = 'Load frame pairs, then calculate the curve.';
  thresholdCurveReadout.textContent = '';
  silhouetteCompositeResult.hidden = true;
  saveSilhouetteCompositeButton.disabled = true;
  if (differenceViewerToggle.checked || thresholdedSilhouetteToggle.checked) {
    frameDifferenceStatus.textContent = selectedFile ? 'Load frame pairs for the current time range.' : 'Choose a video first.';
  }
  if (thresholdedSilhouetteToggle.checked) {
    silhouetteCompositeStatus.textContent = selectedFile ? 'Load frame pairs to preview the threshold.' : 'Choose a video first.';
  }
}

function setDifferenceFrameIndex(index) {
  if (differenceFrameTimestamps.length < 2) return;
  const maximum = differenceFrameTimestamps.length - 2;
  const nextIndex = Math.max(0, Math.min(maximum, Number(index)));
  frameDifferenceSlider.value = String(nextIndex);
  renderDifferenceFrame();
}

async function renderDifferenceFrame() {
  if (!differenceViewerSink || differenceFrameTimestamps.length < 2) return;
  const pairIndex = Number(frameDifferenceSlider.value);
  const firstTimestamp = differenceFrameTimestamps[pairIndex];
  const secondTimestamp = differenceFrameTimestamps[pairIndex + 1];
  const requestId = ++differenceFrameRequest;
  frameDifferenceLabel.textContent = 'Pair ' + (pairIndex + 1) + '/' + (differenceFrameTimestamps.length - 1) + ' · ' +
    (firstTimestamp - differenceVideoTrackStart).toFixed(3) + '–' +
    (secondTimestamp - differenceVideoTrackStart).toFixed(3) + ' s';
  let firstSample = null;
  let secondSample = null;
  try {
    firstSample = await differenceViewerSink.getSample(firstTimestamp);
    secondSample = await differenceViewerSink.getSample(secondTimestamp);
    if (!firstSample || !secondSample || requestId !== differenceFrameRequest) return;
    const firstCanvas = document.createElement('canvas');
    const secondCanvas = document.createElement('canvas');
    firstCanvas.width = secondCanvas.width = frameDifferenceCanvas.width;
    firstCanvas.height = secondCanvas.height = frameDifferenceCanvas.height;
    const firstContext = firstCanvas.getContext('2d', { willReadFrequently: true });
    const secondContext = secondCanvas.getContext('2d', { willReadFrequently: true });
    firstSample.draw(firstContext, 0, 0, firstCanvas.width, firstCanvas.height);
    secondSample.draw(secondContext, 0, 0, secondCanvas.width, secondCanvas.height);
    const firstPixels = firstContext.getImageData(0, 0, firstCanvas.width, firstCanvas.height).data;
    const secondPixels = secondContext.getImageData(0, 0, secondCanvas.width, secondCanvas.height).data;
    const resultContext = frameDifferenceCanvas.getContext('2d');
    const result = resultContext.createImageData(frameDifferenceCanvas.width, frameDifferenceCanvas.height);
    const thresholdMask = thresholdedSilhouetteToggle.checked;
    const threshold = Number(silhouetteThresholdInput.value);
    for (let source = 0, target = 0; source < firstPixels.length; source += 4, target += 4) {
      const firstGray = 0.299 * firstPixels[source] + 0.587 * firstPixels[source + 1] + 0.114 * firstPixels[source + 2];
      const secondGray = 0.299 * secondPixels[source] + 0.587 * secondPixels[source + 1] + 0.114 * secondPixels[source + 2];
      const difference = Math.round(Math.abs(secondGray - firstGray));
      const shownValue = thresholdMask ? (difference >= threshold ? 255 : 0) : difference;
      result.data[target] = shownValue;
      result.data[target + 1] = shownValue;
      result.data[target + 2] = shownValue;
      result.data[target + 3] = 255;
    }
    if (requestId === differenceFrameRequest) {
      resultContext.putImageData(result, 0, 0);
      previousFrameDifferenceButton.disabled = pairIndex === 0;
      nextFrameDifferenceButton.disabled = pairIndex >= differenceFrameTimestamps.length - 2;
    }
  } catch (error) {
    if (requestId === differenceFrameRequest) {
      frameDifferenceStatus.textContent = 'Could not decode this adjacent frame pair: ' + (error?.message || error);
    }
  } finally {
    firstSample?.close?.();
    secondSample?.close?.();
  }
}

async function loadFrameDifferences() {
  if (!selectedFile || differenceListLoading) return;
  const requestId = ++differenceListRequest;
  thresholdCurveRequest += 1;
  thresholdCurveLoading = false;
  thresholdCurveCounts = null;
  thresholdCurvePanel.hidden = true;
  analyzeSilhouetteThresholdCurveButton.disabled = true;
  differenceListLoading = true;
  loadFrameDifferencesButton.disabled = true;
  frameDifferenceStatus.textContent = 'Opening video and indexing decoded frames…';
  frameDifferenceViewer.hidden = true;
  let input = null;
  try {
    const { Input, BlobSource, ALL_FORMATS, VideoSampleSink } = await loadMediaRuntime();
    input = new Input({ formats: ALL_FORMATS, source: new BlobSource(selectedFile) });
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('This file has no video track.');
    if (!await track.canDecode()) throw new Error('This browser cannot decode this video format with the frame-accurate decoder.');
    const width = await track.getDisplayWidth();
    const height = await track.getDisplayHeight();
    const trackStart = await track.getFirstTimestamp();
    const duration = (await track.computeDuration()) - trackStart;
    const startSeconds = limitTimeRangeToggle.checked ? Number(rangeStartInput.value) : 0;
    const endSeconds = limitTimeRangeToggle.checked && rangeEndInput.value.trim() !== ''
      ? Number(rangeEndInput.value)
      : duration;
    if (!Number.isFinite(startSeconds) || !Number.isFinite(endSeconds) || startSeconds < 0 || endSeconds > duration || startSeconds >= endSeconds) {
      throw new Error('Enter a valid start and end time within this video, with the end after the start.');
    }
    const segmentStart = trackStart + startSeconds;
    const segmentEnd = trackStart + endSeconds;
    const sink = new VideoSampleSink(track);
    const timestamps = [];
    let frameCount = 0;
    for await (const sample of sink.samples(segmentStart, segmentEnd)) {
      try {
        timestamps.push(sample.timestamp);
      } finally {
        sample.close();
      }
      frameCount += 1;
      if (requestId !== differenceListRequest) return;
      if (frameCount % 60 === 0) {
        frameDifferenceStatus.textContent = 'Indexed ' + frameCount + ' frames…';
        await new Promise(requestAnimationFrame);
      }
    }
    if (requestId !== differenceListRequest) return;
    if (timestamps.length < 2) throw new Error('The selected section needs at least two decoded frames.');
    differenceVideoTrackStart = trackStart;
    differenceSegmentStart = segmentStart;
    differenceSegmentEnd = segmentEnd;
    differenceFrameSourceWidth = width;
    differenceFrameSourceHeight = height;
    const previewScale = Math.min(1, 1920 / Math.max(width, height));
    frameDifferenceCanvas.width = Math.max(1, Math.round(width * previewScale));
    frameDifferenceCanvas.height = Math.max(1, Math.round(height * previewScale));
    differenceFrameTimestamps = timestamps;
    differenceViewerInput = input;
    differenceViewerSink = sink;
    input = null;
    frameDifferenceSlider.max = String(timestamps.length - 2);
    frameDifferenceSlider.value = '0';
    frameDifferenceSlider.disabled = timestamps.length < 2;
    frameDifferenceViewer.hidden = false;
    frameDifferenceStatus.textContent = timestamps.length + ' frames indexed · ' + (timestamps.length - 1) +
      ' adjacent-frame difference images · ' + startSeconds.toFixed(2) + '–' + endSeconds.toFixed(2) + ' s.';
    buildSilhouetteCompositeButton.disabled = !thresholdedSilhouetteToggle.checked;
    if (thresholdedSilhouetteToggle.checked) {
      silhouetteCompositeStatus.textContent = 'Threshold preview ready. Choose a value, then build the composite.';
    }
    await renderDifferenceFrame();
  } catch (error) {
    if (requestId === differenceListRequest) {
      frameDifferenceStatus.textContent = 'Difference viewer stopped: ' + (error?.message || error);
    }
  } finally {
    await input?.dispose?.();
    if (requestId === differenceListRequest) {
      differenceListLoading = false;
      loadFrameDifferencesButton.disabled = !selectedFile;
      buildSilhouetteCompositeButton.disabled = !selectedFile || !thresholdedSilhouetteToggle.checked || differenceFrameTimestamps.length < 2;
      analyzeSilhouetteThresholdCurveButton.disabled = !selectedFile || !thresholdedSilhouetteToggle.checked || differenceFrameTimestamps.length < 2;
    }
  }
}

function formatThresholdCount(value) {
  return new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

function drawSilhouetteThresholdCurve() {
  if (!thresholdCurveCounts) return;
  const context = thresholdCurveCanvas.getContext('2d');
  const width = thresholdCurveCanvas.width;
  const height = thresholdCurveCanvas.height;
  const margins = { left: 58, right: 12, top: 12, bottom: 40 };
  const plotWidth = width - margins.left - margins.right;
  const plotHeight = height - margins.top - margins.bottom;
  const maximum = Math.max(1, ...Array.from(thresholdCurveCounts.slice(1)));
  const threshold = Math.max(1, Math.min(255, Number(silhouetteThresholdInput.value)));
  const selectedCount = thresholdCurveCounts[threshold];
  const xFor = value => margins.left + ((value - 1) / 254) * plotWidth;
  const yFor = value => margins.top + plotHeight - (value / maximum) * plotHeight;

  context.clearRect(0, 0, width, height);
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.fillStyle = '#f7f9f7';
  context.fillRect(margins.left, margins.top, plotWidth, plotHeight);
  context.font = '11px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
  context.textAlign = 'right';
  context.textBaseline = 'middle';
  for (let tick = 0; tick <= 4; tick += 1) {
    const value = maximum * (1 - tick / 4);
    const y = yFor(value);
    context.strokeStyle = '#dce5df';
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(margins.left, y);
    context.lineTo(width - margins.right, y);
    context.stroke();
    context.fillStyle = '#607169';
    context.fillText(formatThresholdCount(value), margins.left - 7, y);
  }

  context.strokeStyle = '#a94c21';
  context.lineWidth = 2.5;
  context.lineJoin = 'round';
  context.beginPath();
  for (let value = 1; value <= 255; value += 1) {
    const x = xFor(value);
    const y = yFor(thresholdCurveCounts[value]);
    if (value === 1) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.stroke();

  const selectedX = xFor(threshold);
  const selectedY = yFor(selectedCount);
  context.strokeStyle = '#10231c';
  context.setLineDash([4, 3]);
  context.beginPath();
  context.moveTo(selectedX, margins.top);
  context.lineTo(selectedX, margins.top + plotHeight);
  context.stroke();
  context.setLineDash([]);
  context.fillStyle = '#10231c';
  context.beginPath();
  context.arc(selectedX, selectedY, 4.5, 0, Math.PI * 2);
  context.fill();

  context.textAlign = 'center';
  context.textBaseline = 'top';
  context.fillStyle = '#607169';
  for (const value of [1, 64, 128, 192, 255]) {
    context.fillText(String(value), xFor(value), height - margins.bottom + 8);
  }
  context.fillText('Threshold', margins.left + plotWidth / 2, height - 15);
  context.save();
  context.translate(14, margins.top + plotHeight / 2);
  context.rotate(-Math.PI / 2);
  context.fillText('Pixel-pair count', 0, 0);
  context.restore();
  thresholdCurveReadout.textContent = 'Threshold ' + threshold + ' keeps ' +
    formatThresholdCount(selectedCount) + ' pixel-pair samples at the analysis resolution.';
}

function setThresholdFromCurvePointer(event) {
  if (!thresholdCurveCounts) return;
  const bounds = thresholdCurveCanvas.getBoundingClientRect();
  const plotStart = bounds.left + (58 / thresholdCurveCanvas.width) * bounds.width;
  const plotEnd = bounds.left + ((thresholdCurveCanvas.width - 12) / thresholdCurveCanvas.width) * bounds.width;
  if (event.clientX < plotStart || event.clientX > plotEnd) return;
  const value = Math.max(1, Math.min(255, Math.round(1 + ((event.clientX - plotStart) / (plotEnd - plotStart)) * 254)));
  if (Number(silhouetteThresholdInput.value) === value) return;
  silhouetteThresholdInput.value = String(value);
  silhouetteThresholdInput.dispatchEvent(new Event('input', { bubbles: true }));
}

async function analyzeSilhouetteThresholdCurve() {
  if (!selectedFile || !differenceViewerSink || differenceFrameTimestamps.length < 2 || thresholdCurveLoading) return;
  const requestId = ++thresholdCurveRequest;
  thresholdCurveLoading = true;
  thresholdCurveCounts = null;
  analyzeSilhouetteThresholdCurveButton.disabled = true;
  loadFrameDifferencesButton.disabled = true;
  silhouetteThresholdInput.disabled = true;
  frameDifferenceSlider.disabled = true;
  previousFrameDifferenceButton.disabled = true;
  nextFrameDifferenceButton.disabled = true;
  buildSilhouetteCompositeButton.disabled = true;
  thresholdCurvePanel.hidden = false;
  thresholdCurveReadout.textContent = '';
  thresholdCurveStatus.textContent = 'Analyzing adjacent frame pairs…';

  const analysisScale = Math.min(1, 960 / Math.max(differenceFrameSourceWidth, differenceFrameSourceHeight));
  const analysisWidth = Math.max(1, Math.round(differenceFrameSourceWidth * analysisScale));
  const analysisHeight = Math.max(1, Math.round(differenceFrameSourceHeight * analysisScale));
  const analysisCanvas = document.createElement('canvas');
  analysisCanvas.width = analysisWidth;
  analysisCanvas.height = analysisHeight;
  const analysisContext = analysisCanvas.getContext('2d', { willReadFrequently: true });
  const histogram = new Float64Array(256);
  let previousPixels = null;
  let frameCount = 0;

  try {
    for await (const sample of differenceViewerSink.samples(differenceSegmentStart, differenceSegmentEnd)) {
      try {
        if (requestId !== thresholdCurveRequest) return;
        sample.draw(analysisContext, 0, 0, analysisWidth, analysisHeight);
        const currentPixels = analysisContext.getImageData(0, 0, analysisWidth, analysisHeight).data;
        if (previousPixels) {
          for (let source = 0; source < currentPixels.length; source += 4) {
            const previousGray = 0.299 * previousPixels[source] + 0.587 * previousPixels[source + 1] + 0.114 * previousPixels[source + 2];
            const currentGray = 0.299 * currentPixels[source] + 0.587 * currentPixels[source + 1] + 0.114 * currentPixels[source + 2];
            histogram[Math.round(Math.abs(currentGray - previousGray))] += 1;
          }
        }
        previousPixels = currentPixels;
        frameCount += 1;
      } finally {
        sample.close?.();
      }
      if (frameCount % 8 === 0) {
        thresholdCurveStatus.textContent = 'Analyzed ' + frameCount + ' of ' + differenceFrameTimestamps.length + ' frames…';
        await new Promise(requestAnimationFrame);
        if (requestId !== thresholdCurveRequest) return;
      }
    }
    if (requestId !== thresholdCurveRequest) return;
    if (frameCount < 2) throw new Error('The selected section needs at least two decoded frames.');
    const cumulativeCounts = new Float64Array(256);
    let runningCount = 0;
    for (let threshold = 255; threshold >= 1; threshold -= 1) {
      runningCount += histogram[threshold];
      cumulativeCounts[threshold] = runningCount;
    }
    thresholdCurveCounts = cumulativeCounts;
    drawSilhouetteThresholdCurve();
    thresholdCurveStatus.textContent = 'Curve covers ' + (frameCount - 1) + ' adjacent frame pairs at ' +
      analysisWidth + ' × ' + analysisHeight + ' px analysis resolution. Counts include repeated positions across pairs.';
  } catch (error) {
    if (requestId === thresholdCurveRequest) {
      thresholdCurveStatus.textContent = 'Threshold curve stopped: ' + (error?.message || error);
    }
  } finally {
    if (requestId === thresholdCurveRequest) {
      thresholdCurveLoading = false;
      loadFrameDifferencesButton.disabled = !selectedFile;
      analyzeSilhouetteThresholdCurveButton.disabled = !selectedFile || !thresholdedSilhouetteToggle.checked || differenceFrameTimestamps.length < 2;
      silhouetteThresholdInput.disabled = false;
      frameDifferenceSlider.disabled = differenceFrameTimestamps.length < 2;
      const pairIndex = Number(frameDifferenceSlider.value);
      previousFrameDifferenceButton.disabled = pairIndex <= 0;
      nextFrameDifferenceButton.disabled = pairIndex >= differenceFrameTimestamps.length - 2;
      buildSilhouetteCompositeButton.disabled = !selectedFile || !thresholdedSilhouetteToggle.checked || differenceFrameTimestamps.length < 2;
    }
  }
}

function saveSilhouetteComposite() {
  const requestId = silhouetteBuildRequest;
  silhouetteCompositeCanvas.toBlob(blob => {
    if (!blob || requestId !== silhouetteBuildRequest) {
      if (!blob && requestId === silhouetteBuildRequest) {
        silhouetteCompositeStatus.textContent = 'The browser could not create the composite PNG.';
      }
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'silhouette-composite-threshold-' + silhouetteThresholdInput.value + '.png';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, 'image/png');
}

async function buildSilhouetteComposite() {
  if (!selectedFile || differenceFrameTimestamps.length < 2 || differenceListLoading) return;
  const requestId = ++silhouetteBuildRequest;
  const threshold = Number(silhouetteThresholdInput.value);
  const keepColour = !silhouetteMonochromeToggle.checked;
  buildSilhouetteCompositeButton.disabled = true;
  silhouetteCompositeResult.hidden = true;
  saveSilhouetteCompositeButton.disabled = true;
  silhouetteCompositeStatus.textContent = 'Decoding the selected section and copying threshold-selected source pixels…';
  let input = null;
  try {
    const { Input, BlobSource, ALL_FORMATS, VideoSampleSink } = await loadMediaRuntime();
    input = new Input({ formats: ALL_FORMATS, source: new BlobSource(selectedFile) });
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('This file has no video track.');
    if (!await track.canDecode()) throw new Error('This browser cannot decode this video format with the frame-accurate decoder.');
    const width = await track.getDisplayWidth();
    const height = await track.getDisplayHeight();
    if (!width || !height) throw new Error('This video has no usable picture dimensions.');
    const trackStart = await track.getFirstTimestamp();
    const duration = (await track.computeDuration()) - trackStart;
    const startSeconds = limitTimeRangeToggle.checked ? Number(rangeStartInput.value) : 0;
    const endSeconds = limitTimeRangeToggle.checked && rangeEndInput.value.trim() !== ''
      ? Number(rangeEndInput.value)
      : duration;
    if (!Number.isFinite(startSeconds) || !Number.isFinite(endSeconds) || startSeconds < 0 || endSeconds > duration || startSeconds >= endSeconds) {
      throw new Error('Enter a valid start and end time within this video, with the end after the start.');
    }

    const scratchCanvas = document.createElement('canvas');
    scratchCanvas.width = width;
    scratchCanvas.height = height;
    const scratchContext = scratchCanvas.getContext('2d', { willReadFrequently: true });
    const sink = new VideoSampleSink(track);
    const segmentStart = trackStart + startSeconds;
    const segmentEnd = trackStart + endSeconds;
    let backgroundPixels = null;
    let compositePixels = null;
    let previousPixels = null;
    let frameCount = 0;

    for await (const sample of sink.samples(segmentStart, segmentEnd)) {
      let sourcePixels;
      try {
        sample.draw(scratchContext, 0, 0, width, height);
        sourcePixels = new Uint8ClampedArray(scratchContext.getImageData(0, 0, width, height).data);
      } finally {
        sample.close();
      }
      if (requestId !== silhouetteBuildRequest) return;

      if (frameCount === 0) {
        backgroundPixels = sourcePixels;
        compositePixels = new Uint8ClampedArray(sourcePixels);
        if (!keepColour) {
          for (let pixel = 0; pixel < compositePixels.length; pixel += 4) {
            const gray = Math.round(0.299 * sourcePixels[pixel] + 0.587 * sourcePixels[pixel + 1] + 0.114 * sourcePixels[pixel + 2]);
            compositePixels[pixel] = gray;
            compositePixels[pixel + 1] = gray;
            compositePixels[pixel + 2] = gray;
            compositePixels[pixel + 3] = 255;
          }
        }
      } else {
        for (let pixel = 0; pixel < sourcePixels.length; pixel += 4) {
          const previousGray = 0.299 * previousPixels[pixel] + 0.587 * previousPixels[pixel + 1] + 0.114 * previousPixels[pixel + 2];
          const currentGray = 0.299 * sourcePixels[pixel] + 0.587 * sourcePixels[pixel + 1] + 0.114 * sourcePixels[pixel + 2];
          if (Math.abs(currentGray - previousGray) < threshold) continue;
          const backgroundGray = 0.299 * backgroundPixels[pixel] + 0.587 * backgroundPixels[pixel + 1] + 0.114 * backgroundPixels[pixel + 2];
          const previousDeviation = Math.abs(previousGray - backgroundGray);
          const currentDeviation = Math.abs(currentGray - backgroundGray);
          if (Math.max(previousDeviation, currentDeviation) < Math.max(1, threshold * 0.5)) continue;
          const source = previousDeviation > currentDeviation ? previousPixels : sourcePixels;
          if (keepColour) {
            compositePixels[pixel] = source[pixel];
            compositePixels[pixel + 1] = source[pixel + 1];
            compositePixels[pixel + 2] = source[pixel + 2];
          } else {
            const gray = Math.round(0.299 * source[pixel] + 0.587 * source[pixel + 1] + 0.114 * source[pixel + 2]);
            compositePixels[pixel] = gray;
            compositePixels[pixel + 1] = gray;
            compositePixels[pixel + 2] = gray;
          }
          compositePixels[pixel + 3] = 255;
        }
      }
      previousPixels = sourcePixels;
      frameCount += 1;
      if (frameCount % 4 === 0) {
        silhouetteCompositeStatus.textContent = 'Processed ' + frameCount + ' of about ' + differenceFrameTimestamps.length + ' frames…';
        await new Promise(requestAnimationFrame);
      }
    }
    if (requestId !== silhouetteBuildRequest) return;
    if (frameCount < 2 || !compositePixels) throw new Error('The selected section needs at least two decoded frames.');
    silhouetteCompositeCanvas.width = width;
    silhouetteCompositeCanvas.height = height;
    const resultContext = silhouetteCompositeCanvas.getContext('2d');
    resultContext.putImageData(new ImageData(compositePixels, width, height), 0, 0);
    silhouetteCompositeResult.hidden = false;
    saveSilhouetteCompositeButton.disabled = false;
    silhouetteCompositeStatus.textContent = frameCount + ' frames processed at threshold ' + threshold +
      ' · source pixels copied from the appropriate side of each changed pair · ' + (keepColour ? 'colour' : 'monochrome') + ' output.';
  } catch (error) {
    if (requestId === silhouetteBuildRequest) {
      silhouetteCompositeStatus.textContent = 'Composite stopped: ' + (error?.message || error);
    }
  } finally {
    await input?.dispose?.();
    if (requestId === silhouetteBuildRequest) {
      buildSilhouetteCompositeButton.disabled = !selectedFile || !thresholdedSilhouetteToggle.checked || differenceFrameTimestamps.length < 2;
    }
  }
}

function updateDifferenceToolsVisibility() {
  differenceViewerControls.hidden = !differenceViewerToggle.checked && !thresholdedSilhouetteToggle.checked;
  thresholdedSilhouetteControls.hidden = !thresholdedSilhouetteToggle.checked;
  resetFrameDifferenceViewer();
}

differenceViewerToggle.addEventListener('change', updateDifferenceToolsVisibility);
thresholdedSilhouetteToggle.addEventListener('change', updateDifferenceToolsVisibility);
silhouetteThresholdInput.addEventListener('input', () => {
  silhouetteBuildRequest += 1;
  silhouetteThresholdValue.textContent = silhouetteThresholdInput.value;
  silhouetteCompositeResult.hidden = true;
  saveSilhouetteCompositeButton.disabled = true;
  buildSilhouetteCompositeButton.disabled = !selectedFile || !thresholdedSilhouetteToggle.checked || differenceFrameTimestamps.length < 2;
  if (thresholdedSilhouetteToggle.checked) {
    silhouetteCompositeStatus.textContent = 'Threshold changed. Preview the mask, then rebuild the composite.';
    drawSilhouetteThresholdCurve();
    renderDifferenceFrame();
  }
});
loadFrameDifferencesButton.addEventListener('click', loadFrameDifferences);
analyzeSilhouetteThresholdCurveButton.addEventListener('click', analyzeSilhouetteThresholdCurve);
thresholdCurveCanvas.addEventListener('pointerdown', event => {
  if (!thresholdCurveCounts || thresholdCurveLoading) return;
  thresholdCurveDragPointer = event.pointerId;
  thresholdCurveCanvas.setPointerCapture(event.pointerId);
  setThresholdFromCurvePointer(event);
});
thresholdCurveCanvas.addEventListener('pointermove', event => {
  if (event.pointerId === thresholdCurveDragPointer) setThresholdFromCurvePointer(event);
});
thresholdCurveCanvas.addEventListener('pointerup', event => {
  if (event.pointerId === thresholdCurveDragPointer) thresholdCurveDragPointer = null;
});
thresholdCurveCanvas.addEventListener('pointercancel', () => { thresholdCurveDragPointer = null; });
frameDifferenceSlider.addEventListener('input', () => setDifferenceFrameIndex(frameDifferenceSlider.value));
previousFrameDifferenceButton.addEventListener('click', () => setDifferenceFrameIndex(Number(frameDifferenceSlider.value) - 1));
nextFrameDifferenceButton.addEventListener('click', () => setDifferenceFrameIndex(Number(frameDifferenceSlider.value) + 1));
buildSilhouetteCompositeButton.addEventListener('click', buildSilhouetteComposite);
saveSilhouetteCompositeButton.addEventListener('click', saveSilhouetteComposite);

updateDifferenceToolsVisibility();

fileInput.addEventListener('change', () => {
  selectedFile = fileInput.files?.[0] || null;
  resetFrameDifferenceViewer();
  fileName.textContent = selectedFile ? selectedFile.name : 'No video selected';
  loadFrameDifferencesButton.disabled = !selectedFile;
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
    if (stabilize) {
      setProgress(0, 'Loading Python and OpenCV…');
      const runtime = await loadAlignmentRuntime();
      alignmentClass = runtime.processorClass;
      const variantConfig = variants.map(v => ({ key: v.key, step: v.step, offset: v.offset }));
      alignmentProcessor = alignmentClass(width, height, Number(document.querySelector('#detect-scale').value), JSON.stringify(variantConfig), createMaximum, document.querySelector('#mask-sky').checked, transformModel, useCustomMatchArea ? JSON.stringify(matchAreaSelection) : 'null');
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
          const outcome = alignmentProcessor.process_frame(source, index);
          if (index < 3) debug('Alignment estimate', `frame=${index + 1}\nresult=${outcome}`);
          variants.forEach(v => { if (index >= v.offset && (index-v.offset)%v.step===0) v.first=false; });
        } else {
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
    const transformLabel = transformModel === 'rigid' ? 'Rigid transform' : 'Uniform-scale transform';
    const rangeSummary = useTimeRange ? ` from ${rangeStartSeconds.toFixed(2)} to ${rangeEndSeconds.toFixed(2)} seconds` : '';
    const matchingAreaSummary = useCustomMatchArea ? ' Feature matching used the selected lasso polygon.' : '';
    const projectionSummary = createMaximum ? ' Minimum and maximum projections were both created.' : '';
    resultSummary.textContent = stabilize
      ? `Full projection includes all ${index} decoded frames${rangeSummary}. ${transformLabel} was applied to ${alignmentProcessor.aligned_count} frames; the reference frame and ${alignmentProcessor.unmatched_count} unmatched frames were included without a warp.${matchingAreaSummary}${projectionSummary}`
      : `Full projection includes all ${index} decoded frames${rangeSummary}.${projectionSummary}`;
    resultPanel.hidden=false; previewPanel.hidden=true;
    setProgress(100, `Projections ready. Processed all ${index} decoded source frames${stabilize ? `; aligned ${alignmentProcessor.aligned_count}, left ${alignmentProcessor.unmatched_count} unwarped` : ''}.`);
  } catch (error) { console.error(error); debug('ERROR', `${error?.name || 'Error'}: ${error?.message || error}`); errorBox.textContent = `Processing stopped: ${error?.message || 'the video could not be decoded.'}`; errorBox.hidden = false; }
  finally {
    alignmentProcessor?.destroy();
    await decodingInput?.dispose?.();
    progressPanel.hidden = true;
    fileInput.disabled = false;
    updateGenerateButton();
  }
}

generateButton.addEventListener('click', generateProjection);
