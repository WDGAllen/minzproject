# Video Projection

Create a grayscale brightness projection from a video in your browser. The app runs on your device; it does not upload the video.

**Open the app:** [wdgallen.github.io/minzproject](https://wdgallen.github.io/minzproject/)

## Use the webpage

1. Open the link above in a modern browser.
2. Select **Choose a video** and choose a video file from your device. The browser must be able to decode the file.
3. Choose the projection options, then select **Generate projection**.
4. When processing finishes, review the results and select **Save image** under any projection to download it as a PNG.

Keep the browser tab open and visible while processing so the browser does not throttle the work.

The full projection is always created. By default it is a **minimum projection**, which keeps the darkest value seen at each pixel across the video and is useful for making moving bright objects leave dark trails. Select **Create both minimum and maximum projections** to keep the minimum result and add a maximum result, which keeps the brightest value at each pixel. The app combines the RGB channels into grayscale after building each projection.

### Background alignment

Turn on **Align the background with OpenCV** to register frames against the first frame before building projections. **Rigid · translation + rotation** is selected by default and keeps frame scale fixed. Choose **Uniform scale** to also compensate for slight zoom. Both models use ORB features at the selected scale and RANSAC to estimate the background transform. Frames without a plausible match are included without a warp. Exposed areas from a warp are filled white, and output dimensions stay the same. Feature detection size trades speed for detail; **Ignore top third** can help when the sky contains moving clouds or birds and the lower landscape has useful texture. Alignment works with minimum and maximum projections, colour outputs, and frame-set projections.

**Fast** analyzes each frame at 35% width and height, so it checks about one eighth as many pixels as the full frame. It is quickest, but may find too few reliable landscape features. **Balanced** at 50% is the recommended starting point. **Detailed** at 70% and **Maximum detail** at 100% can help with fine or soft landscape texture, but take longer; neither changes output resolution. RANSAC still rejects inconsistent feature matches, while **Ignore top third** and the custom lasso can exclude sky or other areas before matching. Moving birds are rejected when the stable landscape supplies most of the matching features.

### Beta tools

These optional tools appear in the **Beta** section below the regular projection options. They are off by default.

- **Custom matching area** is available when background alignment is enabled. Open the first frame and trace a freehand lasso around textured landscape. ORB feature matching is restricted to the polygon. **Ignore top third** can also be enabled; it masks sky features within the lasso.
- **Start and end time** opens a local video preview with a visible trim range. Scrub the preview and set either boundary at the playhead, or enter seconds directly. The start is included and the end is exclusive. Leave End blank to run to the video end. Every decoded frame in the interval is included.
- **Frame-to-frame difference viewer (temporary)** indexes decoded frames and shows the absolute grayscale pixel difference for each adjacent pair. Use Previous, Next, or the slider to step through pairs. It uses the **Start and end time** range when enabled, otherwise it uses the full video. The preview is capped at 1920 pixels on the long edge for responsiveness; camera shake will also appear as change.
- **Thresholded silhouette composite (experimental)** uses the same pair viewer to preview a binary threshold mask. Its optional **Calculate threshold curve** action counts threshold-selected pixels across every adjacent frame pair, then plots the cumulative count for thresholds 1–255. The curve is sampled at up to 960 pixels on the long edge for speed; counts are repeated pixel-pair samples, not unique positions. The current threshold is marked on the curve. Building a composite uses the first frame in the selected section as its base, then copies the original source pixels from the endpoint that differs more from that base. It is a source-pixel composite, not a min/max projection. Output is monochrome by default; uncheck **Monochrome output** to preserve colour. A clean starting frame helps; camera movement and other changing background details can still appear in the result.

The app reads decoded video samples sequentially in presentation order instead of relying on frames sent to the screen compositor. This keeps the sample set the same between Fast, Balanced, Detailed, and Maximum detail alignment runs. The completed result reports how many decoded frames were included, and for aligned projections it reports the chosen transform model and how many frames were warped or included without a warp. It uses Mediabunny and WebCodecs for frame decoding; codecs still need to be supported by the browser. Python and OpenCV load through Pyodide when background alignment is selected. The video remains on the device, but the first run requires an internet connection for these runtime files. The page build label at the top right is **P4V14**.

### Frame-set options

Under **More projections**, select any combination of **Every 2nd frame** through **Every 10th frame**. Each selected interval creates that many offset projections, in addition to the full projection. For example, selecting **Every 2nd frame** makes two images: one from frames 1, 3, 5… and one from frames 2, 4, 6…. Selecting **Every 3rd frame** makes three complementary images. The images are labelled A, B, C, and so on. Selecting several intervals creates all of their images, so larger or more numerous frame sets take longer to process.

**Show live full projection** displays a preview while the full projection is being processed. It is optional and can be turned off to avoid preview updates.

## Example

The first image shows the page and its controls. The remaining images are example projection results.

![Video Projection page and options](Screenshot%202026-12-01%20at%2010.49.48.png)

![Example minimum projection: birds above stone buildings](7428_MIN_Stack-4.jpg)

![Example minimum projection: flock flight paths against the sky](6547_2_MIN_Stack-1.jpg)

![Example minimum projection: birds over a field](projection-2-offset-0%20(1)%202.PNG)

## Run a local copy

To run the project from a downloaded copy of this repository, open a terminal in the project folder and start a local web server:

```sh
python3 -m http.server 8000
```

Then open [http://localhost:8000](http://localhost:8000) in your browser.

## Notes

A browser that cannot decode the video's codec will show an error instead of silently falling back to compositor-based sampling.
