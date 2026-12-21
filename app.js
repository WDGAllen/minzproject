const BUILD_ID = 'R7K3';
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
const timingReportToggle = document.querySelector('#show-timing-report');
const timingReport = document.querySelector('#timing-report');

let selectedFile = null;
let outputUrls = [];
let previewUrl = null;
let alignmentRuntimePromise = null;
let mediaRuntimePromise = null;
let matchAreaSelection = null;
let matchAreaBaseImage = null;
let matchAreaDrag = null;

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
    matchAreaStatus.textContent = selectedFile ? 'Choose a video frame and drag to mark an area.' : 'Choose a video first.';
  }
  if (!customMatchAreaToggle.checked) matchAreaPicker.hidden = true;
});

limitTimeRangeToggle.addEventListener('change', () => {
  timeRangeControls.hidden = !limitTimeRangeToggle.checked;
});

function normalizeMatchArea(x1, y1, x2, y2) {
  return {
    left: Math.min(x1, x2),
    top: Math.min(y1, y2),
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  };
}

function renderMatchArea(area = matchAreaSelection) {
  if (!matchAreaBaseImage) return;
  const context = matchAreaCanvas.getContext('2d');
  const width = matchAreaCanvas.width;
  const height = matchAreaCanvas.height;
  context.putImageData(matchAreaBaseImage, 0, 0);
  if (!area) return;
  const left = area.left * width;
  const top = area.top * height;
  const selectedWidth = area.width * width;
  const selectedHeight = area.height * height;
  context.fillStyle = 'rgba(10, 25, 18, 0.48)';
  context.fillRect(0, 0, width, top);
  context.fillRect(0, top + selectedHeight, width, height - top - selectedHeight);
  context.fillRect(0, top, left, selectedHeight);
  context.fillRect(left + selectedWidth, top, width - left - selectedWidth, selectedHeight);
  context.strokeStyle = '#e36f39';
  context.lineWidth = Math.max(2, width / 420);
  context.strokeRect(left, top, selectedWidth, selectedHeight);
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
      ? `Area selected: ${Math.round(matchAreaSelection.width * 100)}% × ${Math.round(matchAreaSelection.height * 100)}% of the frame.`
      : 'Drag a rectangle over the landscape to select the matching area.';
  } catch (error) {
    matchAreaPicker.hidden = true;
    matchAreaStatus.textContent = `Could not load the frame: ${error?.message || error}`;
  } finally {
    openMatchAreaPickerButton.disabled = !selectedFile;
    openMatchAreaPickerButton.textContent = matchAreaSelection ? 'Adjust matching area' : 'Choose area on first frame';
  }
}

openMatchAreaPickerButton.addEventListener('click', showMatchAreaPicker);
document.querySelector('#clear-match-area').addEventListener('click', () => {
  matchAreaSelection = null;
  renderMatchArea(null);
  matchAreaStatus.textContent = 'No area selected. Drag a rectangle over the landscape.';
  openMatchAreaPickerButton.textContent = 'Choose area on first frame';
});
document.querySelector('#close-match-area-picker').addEventListener('click', () => { matchAreaPicker.hidden = true; });

matchAreaCanvas.addEventListener('pointerdown', event => {
  if (!matchAreaBaseImage) return;
  event.preventDefault();
  const point = matchAreaPoint(event);
  matchAreaDrag = { start: point, current: point };
  matchAreaCanvas.setPointerCapture(event.pointerId);
});
matchAreaCanvas.addEventListener('pointermove', event => {
  if (!matchAreaDrag) return;
  matchAreaDrag.current = matchAreaPoint(event);
  renderMatchArea(normalizeMatchArea(matchAreaDrag.start.x, matchAreaDrag.start.y, matchAreaDrag.current.x, matchAreaDrag.current.y));
});
matchAreaCanvas.addEventListener('pointerup', event => {
  if (!matchAreaDrag) return;
  matchAreaDrag.current = matchAreaPoint(event);
  const area = normalizeMatchArea(matchAreaDrag.start.x, matchAreaDrag.start.y, matchAreaDrag.current.x, matchAreaDrag.current.y);
  matchAreaDrag = null;
  if (area.width * matchAreaCanvas.width < 18 || area.height * matchAreaCanvas.height < 18) {
    renderMatchArea();
    matchAreaStatus.textContent = 'That area is too small. Drag a larger rectangle over the landscape.';
    return;
  }
  matchAreaSelection = area;
  renderMatchArea();
  matchAreaStatus.textContent = `Area selected: ${Math.round(area.width * 100)}% × ${Math.round(area.height * 100)}% of the frame.`;
  openMatchAreaPickerButton.textContent = 'Adjust matching area';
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

fileInput.addEventListener('change', () => {
  selectedFile = fileInput.files?.[0] || null;
  fileName.textContent = selectedFile ? selectedFile.name : 'No video selected';
  generateButton.disabled = !selectedFile;
  matchAreaSelection = null;
  matchAreaBaseImage = null;
  matchAreaDrag = null;
  matchAreaPicker.hidden = true;
  openMatchAreaPickerButton.disabled = !selectedFile;
  openMatchAreaPickerButton.textContent = 'Choose area on first frame';
  matchAreaStatus.textContent = selectedFile ? 'No area selected. Choose the first frame to mark one.' : 'Choose a video first.';
  rangeStartInput.value = '0';
  rangeEndInput.value = '';
  resultPanel.hidden = true;
  errorBox.hidden = true;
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
  timingReport.hidden = true; timingReport.textContent = '';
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
    const showTimingReport = timingReportToggle.checked;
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
    const useMaximum = document.querySelector('#projection-mode').checked;
    const includeColorProjection = document.querySelector('#color-projections').checked;
    const transformModel = document.querySelector('#transform-model').value;
    const modeName = useMaximum ? 'maximum' : 'minimum';
    const variants = [{ step: 1, offset: 0, title: 'FULL PROJECTION', label: '' }];
    if (document.querySelector('#every-2').checked) for (let offset=0; offset<2; offset++) variants.push({step:2,offset,title:'EVERY 2ND FRAME',label:String.fromCharCode(65+offset)});
    if (document.querySelector('#every-3').checked) for (let offset=0; offset<3; offset++) variants.push({step:3,offset,title:'EVERY 3RD FRAME',label:String.fromCharCode(65+offset)});
    document.querySelectorAll('.extra-step:checked').forEach(input => {
      const step=Number(input.dataset.step);
      for(let offset=0;offset<step;offset++) variants.push({step,offset,title:`EVERY ${step}TH FRAME`,label:String.fromCharCode(65+offset)});
    });
    variants.forEach((v, i) => { v.key = `${v.step}:${v.offset}:${i}`; v.minimum = stabilize ? null : new Uint8Array(width*height*3); v.first=true; });
    if (stabilize) {
      setProgress(0, 'Loading Python and OpenCV…');
      const runtime = await loadAlignmentRuntime();
      alignmentClass = runtime.processorClass;
      const variantConfig = variants.map(v => ({ key: v.key, step: v.step, offset: v.offset }));
      alignmentProcessor = alignmentClass(width, height, Number(document.querySelector('#detect-scale').value), JSON.stringify(variantConfig), useMaximum, document.querySelector('#mask-sky').checked, transformModel, useCustomMatchArea ? JSON.stringify(matchAreaSelection) : 'null');
    }
    const livePreview = document.querySelector('#live-preview').checked;
    let lastPreviewAt = 0;
    const displayScale=Math.min(1,480/width,320/height);
    const previewCanvas = livePreview ? document.createElement('canvas') : null;
    if (previewCanvas) { previewCanvas.width=Math.max(1,Math.round(width*displayScale)); previewCanvas.height=Math.max(1,Math.round(height*displayScale)); previewPanel.hidden=false; }
    debug('Frame plan', `sequential decoded samples in presentation order\ncanvas=${frameCanvas.width}x${frameCanvas.height}\nrange=${rangeStartSeconds.toFixed(3)}–${rangeEndSeconds.toFixed(3)} s\nalignment=${stabilize ? 'ORB + RANSAC to first frame' : 'off'}${useCustomMatchArea ? '\nmatching area=custom rectangle' : ''}`);
    setProgress(0, `Preparing ${width} × ${height} image…`);
    let index = 0;
    const frameTiming = { duplicateTimestamps: 0, timestampRegressions: 0, checkedIntervals: 0, longGaps: 0, gapExamples: [], previous: null };
    const sampleIterator = useTimeRange ? sink.samples(segmentStart, segmentEnd) : sink.samples();
    for await (const sample of sampleIterator) {
      const sampleTimestamp = sample.timestamp;
      if (showTimingReport && frameTiming.previous) {
        const interval = sampleTimestamp - frameTiming.previous.timestamp;
        if (Math.abs(interval) < 0.000001) frameTiming.duplicateTimestamps += 1;
        else if (interval < 0) frameTiming.timestampRegressions += 1;
        else if (frameTiming.previous.duration > 0) {
          frameTiming.checkedIntervals += 1;
          if (interval > frameTiming.previous.duration * 1.5 + 0.000001) {
            frameTiming.longGaps += 1;
            if (frameTiming.gapExamples.length < 8) {
              frameTiming.gapExamples.push({ start: frameTiming.previous.timestamp - trackStart, end: sampleTimestamp - trackStart, interval });
            }
          }
        }
      }
      if (showTimingReport) frameTiming.previous = { timestamp: sampleTimestamp, duration: sample.duration };
      try {
        sample.draw(context, 0, 0, width, height);
        const source = context.getImageData(0, 0, width, height).data;
        if (stabilize) {
          const outcome = alignmentProcessor.process_frame(source, index);
          if (index < 3) debug('Alignment estimate', `frame=${index + 1}\nresult=${outcome}`);
          variants.forEach(v => { if (index >= v.offset && (index-v.offset)%v.step===0) v.first=false; });
        } else {
          for (const v of variants) if (index >= v.offset && (index-v.offset)%v.step===0) { const minimum=v.minimum; if(v.first){for(let p=0,q=0;q<minimum.length;p+=4,q+=3){minimum[q]=source[p];minimum[q+1]=source[p+1];minimum[q+2]=source[p+2];}v.first=false;} else {for(let p=0,q=0;q<minimum.length;p+=4,q+=3){minimum[q]=useMaximum?Math.max(minimum[q],source[p]):Math.min(minimum[q],source[p]);minimum[q+1]=useMaximum?Math.max(minimum[q+1],source[p+1]):Math.min(minimum[q+1],source[p+1]);minimum[q+2]=useMaximum?Math.max(minimum[q+2],source[p+2]):Math.min(minimum[q+2],source[p+2]);}} }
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
    const outputVariants = includeColorProjection
      ? variants.flatMap(v => [v, { ...v, title: `${v.title} — COLOUR`, color: true }])
      : variants;
    setProgress(99, `Building ${outputVariants.length} projection images…`);
    for (const v of outputVariants) {
      let output;
      let outputWidth = width;
      let outputHeight = height;
      if (stabilize) {
        const outputPixels = alignmentProcessor.get_result(v.key, Boolean(v.color));
        output = context.createImageData(outputWidth, outputHeight);
        output.data.set(outputPixels.toJs());
        outputPixels.destroy();
      } else {
        output=context.createImageData(width,height);
        for(let p=0,q=0;q<v.minimum.length;p+=4,q+=3){if(v.color){output.data[p]=v.minimum[q];output.data[p+1]=v.minimum[q+1];output.data[p+2]=v.minimum[q+2];}else{const gray=Math.floor(.299*v.minimum[q]+.587*v.minimum[q+1]+.114*v.minimum[q+2]);output.data[p]=output.data[p+1]=output.data[p+2]=gray;}output.data[p+3]=255;}
      }
      if (frameCanvas.width !== outputWidth || frameCanvas.height !== outputHeight) { frameCanvas.width=outputWidth; frameCanvas.height=outputHeight; }
      context.putImageData(output,0,0); const blob=await new Promise(resolve=>frameCanvas.toBlob(resolve,'image/png')); const url=URL.createObjectURL(blob); outputUrls.push(url);
      if (!v.label) resultSize.textContent=`${outputWidth} × ${outputHeight}`;
      let group=resultImages.querySelector(`[data-group="${v.title}"]`);
      if(!group){group=document.createElement('section');group.dataset.group=v.title;group.className='projection-group';const heading=document.createElement('h3');heading.textContent=v.title;group.append(heading);resultImages.append(group);}
      const article=document.createElement('article'); if(v.label){const label=document.createElement('h4');label.textContent=`Image ${v.label}`;article.append(label);}
      const wrap=document.createElement('div');wrap.className='image-wrap';const img=document.createElement('img');img.src=url;img.width=outputWidth;img.height=outputHeight;img.alt=`${v.title}${v.label?` ${v.label}`:''} ${modeName}-intensity projection`;wrap.append(img);article.append(wrap);
      const save=document.createElement('button');save.className='secondary save-image';save.textContent='Save image';save.addEventListener('click',()=>{const a=document.createElement('a');a.href=url;a.download=`projection-${v.step}-offset-${v.offset}${v.color?'-colour':''}.png`;a.click();});article.append(save);group.append(article);
      setProgress(99, `Built ${resultImages.querySelectorAll('article').length} of ${outputVariants.length} projection images…`);
    }
    const transformLabel = transformModel === 'rigid' ? 'Rigid transform' : 'Uniform-scale transform';
    const rangeSummary = useTimeRange ? ` from ${rangeStartSeconds.toFixed(2)} to ${rangeEndSeconds.toFixed(2)} seconds` : '';
    const matchingAreaSummary = useCustomMatchArea ? ' Feature matching used the selected rectangle.' : '';
    resultSummary.textContent = stabilize
      ? `Full projection includes all ${index} decoded frames${rangeSummary}. ${transformLabel} was applied to ${alignmentProcessor.aligned_count} frames; the reference frame and ${alignmentProcessor.unmatched_count} unmatched frames were included without a warp.${matchingAreaSummary}`
      : `Full projection includes all ${index} decoded frames${rangeSummary}.`;
    if (showTimingReport) {
      const gapDescription = frameTiming.longGaps
        ? `Long intervals (>1.5× the preceding frame duration): ${frameTiming.longGaps} of ${frameTiming.checkedIntervals}${frameTiming.gapExamples.length ? `; examples: ${frameTiming.gapExamples.map(gap => `${gap.start.toFixed(2)}–${gap.end.toFixed(2)} s (${gap.interval.toFixed(3)} s)`).join(', ')}` : ''}.`
        : frameTiming.checkedIntervals
          ? `Long intervals (>1.5× the preceding frame duration): none of ${frameTiming.checkedIntervals} checked intervals.`
          : 'Long intervals could not be assessed because frame durations were unavailable.';
      const duplicateDescription = frameTiming.duplicateTimestamps
        ? `Duplicate timestamps flagged: ${frameTiming.duplicateTimestamps}.`
        : 'Duplicate timestamps: none.';
      const regressionDescription = frameTiming.timestampRegressions
        ? `Timestamp regressions flagged: ${frameTiming.timestampRegressions}.`
        : 'Timestamp regressions: none.';
      timingReport.textContent = `Frame timing · ${useTimeRange ? 'selected range' : 'full video'}: ${index} decoded frames. ${duplicateDescription} ${regressionDescription} ${gapDescription} A flagged interval can be normal in variable-frame-rate footage and does not by itself prove a missing frame.`;
      timingReport.hidden = false;
    }
    resultPanel.hidden=false; previewPanel.hidden=true;
    setProgress(100, `Projections ready. Processed all ${index} decoded source frames${stabilize ? `; aligned ${alignmentProcessor.aligned_count}, left ${alignmentProcessor.unmatched_count} unwarped` : ''}.`);
  } catch (error) { console.error(error); debug('ERROR', `${error?.name || 'Error'}: ${error?.message || error}`); errorBox.textContent = `Processing stopped: ${error?.message || 'the video could not be decoded.'}`; errorBox.hidden = false; }
  finally { alignmentProcessor?.destroy(); await decodingInput?.dispose?.(); progressPanel.hidden=true; generateButton.disabled = !selectedFile; fileInput.disabled = false; }
}

generateButton.addEventListener('click', generateProjection);
