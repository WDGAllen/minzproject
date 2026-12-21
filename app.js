const fileInput = document.querySelector('#video-file');
const fileName = document.querySelector('#file-name');
const generateButton = document.querySelector('#generate');
const video = document.querySelector('#video');
const frameCanvas = document.querySelector('#frame-canvas');
const progressPanel = document.querySelector('#progress-panel');
const progressBar = document.querySelector('#progress-bar');
const progressPercent = document.querySelector('#progress-percent');
const progressDetail = document.querySelector('#progress-detail');
const resultPanel = document.querySelector('#result-panel');
const resultImages = document.querySelector('#result-images');
const resultSize = document.querySelector('#result-size');
const previewPanel = document.querySelector('#preview-panel');
const previewImage = document.querySelector('#preview-image');
const previewFrame = document.querySelector('#preview-frame');
const errorBox = document.querySelector('#error');
const debugLog = document.querySelector('#debug-log');
const stabilizationToggle = document.querySelector('#stabilize');
const stabilizationOptions = document.querySelector('#stabilization-options');

let selectedFile = null;
let outputUrls = [];
let previewUrl = null;
let alignmentRuntimePromise = null;

stabilizationToggle.addEventListener('change', () => {
  stabilizationOptions.hidden = !stabilizationToggle.checked;
});

async function loadAlignmentRuntime() {
  if (!alignmentRuntimePromise) {
    alignmentRuntimePromise = (async () => {
      if (typeof window.loadPyodide !== 'function') throw new Error('Could not load the Python runtime from the Pyodide CDN.');
      const pyodide = await window.loadPyodide({ indexURL: 'https://cdn.jsdelivr.net/pyodide/v0.28.1/full/' });
      await pyodide.loadPackage('opencv-python');
      const response = await fetch('alignment.py');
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
  resultPanel.hidden = true;
  errorBox.hidden = true;
});

function setProgress(value, detail) {
  const percent = Math.max(0, Math.min(100, Math.round(value)));
  progressBar.style.width = `${percent}%`;
  progressPercent.textContent = `${percent}%`;
  progressDetail.textContent = detail;
}

function waitForEvent(target, event, timeout = 30000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(new Error('Video decoding timed out.')); }, timeout);
    const cleanup = () => { clearTimeout(timer); target.removeEventListener(event, onEvent); target.removeEventListener('error', onError); };
    const onEvent = () => { cleanup(); resolve(); };
    const onError = () => { cleanup(); reject(new Error('The video could not be decoded.')); };
    target.addEventListener(event, onEvent, { once: true }); target.addEventListener('error', onError, { once: true });
  });
}

function nextPresentedFrame() {
  return new Promise((resolve, reject) => {
    if (!video.requestVideoFrameCallback) {
      reject(new Error('This browser does not support accurate frame-by-frame video processing.'));
      return;
    }
    let callbackId;
    if (video.ended) {
      resolve(null);
      return;
    }
    const cleanup = () => video.removeEventListener('ended', onEnded);
    const onEnded = () => {
      cleanup();
      if (callbackId !== undefined) video.cancelVideoFrameCallback?.(callbackId);
      resolve(null);
    };
    video.addEventListener('ended', onEnded, { once: true });
    callbackId = video.requestVideoFrameCallback((now, metadata) => {
      cleanup();
      resolve(metadata);
    });
  });
}

async function generateProjection() {
  if (!selectedFile) return;
  errorBox.hidden = true; resultPanel.hidden = true; previewPanel.hidden = true; progressPanel.hidden = false; generateButton.disabled = true; fileInput.disabled = true;
  outputUrls.forEach(URL.revokeObjectURL); outputUrls = []; resultImages.replaceChildren();
  if (previewUrl) URL.revokeObjectURL(previewUrl); previewUrl = null;
  const objectUrl = URL.createObjectURL(selectedFile);
  let alignmentProcessor = null;
  let alignmentClass = null;
  try {
    video.src = objectUrl; video.load(); await waitForEvent(video, 'loadedmetadata');
    const width = video.videoWidth; const height = video.videoHeight;
    if (!width || !height || !Number.isFinite(video.duration)) throw new Error('This video has no usable picture data.');
    debugLog.textContent = '';
    debug('Metadata loaded', `file=${selectedFile.name}\nvideo=${width}x${height}\nduration=${video.duration.toFixed(3)} s\nreadyState=${video.readyState}\nnetworkState=${video.networkState}`);
    frameCanvas.width = width; frameCanvas.height = height;
    const context = frameCanvas.getContext('2d', { willReadFrequently: true });
    const useMaximum = document.querySelector('#projection-mode').checked;
    const includeColorProjection = document.querySelector('#color-projections').checked;
    const stabilize = stabilizationToggle.checked;
    const cropFraction = Number(document.querySelector('#stabilization-crop').value);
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
      alignmentProcessor = alignmentClass(width, height, Number(document.querySelector('#detect-scale').value), JSON.stringify(variantConfig), useMaximum, document.querySelector('#mask-sky').checked);
    }
    const livePreview = document.querySelector('#live-preview').checked;
    let lastPreviewAt = 0;
    const previewSourceWidth = stabilize ? width - 2 * Math.round(width * cropFraction) : width;
    const previewSourceHeight = stabilize ? height - 2 * Math.round(height * cropFraction) : height;
    const displayScale=Math.min(1,480/previewSourceWidth,320/previewSourceHeight);
    const previewCanvas = livePreview ? document.createElement('canvas') : null;
    if (previewCanvas) { previewCanvas.width=Math.max(1,Math.round(previewSourceWidth*displayScale)); previewCanvas.height=Math.max(1,Math.round(previewSourceHeight*displayScale)); previewPanel.hidden=false; }
    debug('Frame plan', `decoder-driven presentation order\ncanvas=${frameCanvas.width}x${frameCanvas.height}\nalignment=${stabilize ? 'ORB + RANSAC to first frame' : 'off'}`);
    setProgress(0, `Preparing ${width} × ${height} image…`);
    video.playbackRate = 0.25;
    let index = 0;
    let previousPresentedFrames = null;
    let observedPresentationGaps = 0;
    let nextFrame = nextPresentedFrame();
    await video.play();
    while (true) {
      const metadata = await nextFrame;
      if (!metadata) break;
      // Pause as soon as a frame is presented, then arm the next callback
      // before resuming so no frame can slip through between iterations.
      video.pause();
      if (previousPresentedFrames !== null && metadata.presentedFrames > previousPresentedFrames + 1) {
        observedPresentationGaps += metadata.presentedFrames - previousPresentedFrames - 1;
      }
      previousPresentedFrames = metadata.presentedFrames;
      context.drawImage(video, 0, 0, width, height);
      const source = context.getImageData(0, 0, width, height).data;
      let sourceMax = Math.max(source[0], source[1], source[2]);
      if (index < 3) {
        let nonBlack = 0;
        for (let p = 0; p < source.length; p += 4) if (source[p] || source[p + 1] || source[p + 2]) nonBlack += 1;
        debug(`Decoded frame ${index + 1}`, `time=${video.currentTime.toFixed(3)}\nreadyState=${video.readyState}\npixel[0]=rgb(${source[0]},${source[1]},${source[2]})\nnonBlackPixels=${nonBlack}/${width * height}\nsourceMax=${sourceMax}`);
      }
      if (stabilize) {
        const outcome = alignmentProcessor.process_frame(source, index);
        if (index < 3) debug('Alignment estimate', `frame=${index + 1}\nresult=${outcome}`);
        variants.forEach(v => { if (index >= v.offset && (index-v.offset)%v.step===0) v.first=false; });
      } else {
        for (const v of variants) if (index >= v.offset && (index-v.offset)%v.step===0) { const minimum=v.minimum; if(v.first){for(let p=0,q=0;q<minimum.length;p+=4,q+=3){minimum[q]=source[p];minimum[q+1]=source[p+1];minimum[q+2]=source[p+2];}v.first=false;} else {for(let p=0,q=0;q<minimum.length;p+=4,q+=3){minimum[q]=useMaximum?Math.max(minimum[q],source[p]):Math.min(minimum[q],source[p]);minimum[q+1]=useMaximum?Math.max(minimum[q+1],source[p+1]):Math.min(minimum[q+1],source[p+1]);minimum[q+2]=useMaximum?Math.max(minimum[q+2],source[p+2]):Math.min(minimum[q+2],source[p+2]);}} }
      }
      const now=performance.now();
      if (livePreview && !variants[0].first && now-lastPreviewAt>=10000) {
        const previewContext=previewCanvas.getContext('2d'); let image;
        if (stabilize) {
          const previewPixels = alignmentProcessor.get_preview(variants[0].key, cropFraction, previewCanvas.width, previewCanvas.height);
          image = new ImageData(new Uint8ClampedArray(previewPixels.toJs()), previewCanvas.width, previewCanvas.height);
          previewPixels.destroy();
        } else {
          image=previewContext.createImageData(previewCanvas.width,previewCanvas.height); const minimum=variants[0].minimum;
          for(let y=0;y<previewCanvas.height;y++)for(let x=0;x<previewCanvas.width;x++){const source=(Math.floor(y/displayScale)*width+Math.floor(x/displayScale))*3;const p=(y*previewCanvas.width+x)*4;const gray=Math.floor(.299*minimum[source]+.587*minimum[source+1]+.114*minimum[source+2]);image.data[p]=image.data[p+1]=image.data[p+2]=gray;image.data[p+3]=255;}
        }
        previewContext.putImageData(image,0,0);
        previewFrame.textContent=`Frame ${index+1} at ${metadata.mediaTime.toFixed(2)} s`;
        previewCanvas.toBlob(blob=>{if(blob){if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=URL.createObjectURL(blob);previewImage.src=previewUrl;}},'image/jpeg',0.82);
        lastPreviewAt=now;
      }
      index += 1;
      if (index % 2 === 0) setProgress(Math.min(99, video.currentTime / video.duration * 100), `Reading decoded frame ${index} at ${video.currentTime.toFixed(2)} s`);
      nextFrame = nextPresentedFrame();
      await video.play();
    }
    video.pause();
    debug('Frame processing complete', `processedFrames=${index}\npresentationGapsReported=${observedPresentationGaps}${stabilize ? `\naligned=${alignmentProcessor.aligned_count}\nunmatched=${alignmentProcessor.unmatched_count}` : ''}`);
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
        const marginX = Math.round(width * cropFraction);
        const marginY = Math.round(height * cropFraction);
        outputWidth -= marginX * 2;
        outputHeight -= marginY * 2;
        const outputPixels = alignmentProcessor.get_result(v.key, Boolean(v.color), cropFraction);
        output = new ImageData(new Uint8ClampedArray(outputPixels.toJs()), outputWidth, outputHeight);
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
    resultPanel.hidden=false; previewPanel.hidden=true;
    setProgress(100, `Projections ready. Processed ${index} frames; browser-reported presentation gaps: ${observedPresentationGaps}${stabilize ? `; aligned ${alignmentProcessor.aligned_count}, left ${alignmentProcessor.unmatched_count} unwarped` : ''}.`);
  } catch (error) { console.error(error); debug('ERROR', `${error?.name || 'Error'}: ${error?.message || error}`); errorBox.textContent = `Processing stopped: ${error?.message || 'the video could not be decoded.'}`; errorBox.hidden = false; }
  finally { alignmentProcessor?.destroy(); progressPanel.hidden=true; generateButton.disabled = !selectedFile; fileInput.disabled = false; video.removeAttribute('src'); video.load(); }
}

generateButton.addEventListener('click', generateProjection);
