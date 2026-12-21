"""OpenCV frame alignment and projection accumulation for Pyodide."""

import json

import cv2
import numpy as np


class AlignedProjection:
    def __init__(self, width, height, detect_scale, variants_json, use_maximum, mask_sky):
        self.width = int(width)
        self.height = int(height)
        self.scale = float(detect_scale)
        self.use_maximum = bool(use_maximum)
        self.variants = json.loads(variants_json)
        self.mask_sky = bool(mask_sky)
        self.orb = cv2.ORB_create(nfeatures=900, scaleFactor=1.2, nlevels=8)
        self.matcher = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True)
        self.reference_kp = None
        self.reference_desc = None
        self.accumulators = {v["key"]: None for v in self.variants}
        self.aligned_count = 0
        self.unmatched_count = 0
        self.crop_fraction = 0.03

    def process_frame(self, js_pixels, frame_index):
        pixels = np.asarray(js_pixels.to_py(), dtype=np.uint8).reshape((self.height, self.width, 4))
        bgr = cv2.cvtColor(pixels[:, :, :3], cv2.COLOR_RGB2BGR)
        gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
        small = cv2.resize(gray, None, fx=self.scale, fy=self.scale, interpolation=cv2.INTER_AREA)
        mask = None
        if self.mask_sky:
            mask = np.full(small.shape, 255, dtype=np.uint8)
            mask[: int(small.shape[0] * 0.33), :] = 0
        keypoints, descriptors = self.orb.detectAndCompute(small, mask)

        if self.reference_kp is None:
            self.reference_kp = keypoints
            self.reference_desc = descriptors
            aligned = bgr
            outcome = "reference"
        else:
            matrix = None
            if descriptors is not None and self.reference_desc is not None:
                matches = sorted(self.matcher.match(descriptors, self.reference_desc), key=lambda match: match.distance)
                matches = matches[: min(500, len(matches))]
                if len(matches) >= 8:
                    inv_scale = 1.0 / self.scale
                    src = np.float32([keypoints[m.queryIdx].pt for m in matches]) * inv_scale
                    dst = np.float32([self.reference_kp[m.trainIdx].pt for m in matches]) * inv_scale
                    matrix, inliers = cv2.estimateAffinePartial2D(
                        src,
                        dst,
                        method=cv2.RANSAC,
                        ransacReprojThreshold=3.0,
                        maxIters=1000,
                        confidence=0.99,
                        refineIters=10,
                    )
                    inlier_count = int(inliers.sum()) if inliers is not None else 0
                    if matrix is not None:
                        scale = float(np.hypot(matrix[0, 0], matrix[1, 0]))
                        angle = float(np.degrees(np.arctan2(matrix[1, 0], matrix[0, 0])))
                        good = inlier_count >= 6 and inlier_count / len(matches) >= 0.2
                        good = good and abs(matrix[0, 2]) <= self.width * 0.08 and abs(matrix[1, 2]) <= self.height * 0.08
                        good = good and 0.92 <= scale <= 1.08 and abs(angle) <= 8
                        if not good:
                            matrix = None
            if matrix is None:
                # A failed match should not apply a stale or implausible warp.
                aligned = bgr
                self.unmatched_count += 1
                outcome = "unmatched"
            else:
                aligned = cv2.warpAffine(
                    bgr, matrix, (self.width, self.height),
                    flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE,
                )
                self.aligned_count += 1
                outcome = "aligned"

        for variant in self.variants:
            if int(frame_index) < variant["offset"] or (int(frame_index) - variant["offset"]) % variant["step"]:
                continue
            current = self.accumulators[variant["key"]]
            if current is None:
                self.accumulators[variant["key"]] = aligned.copy()
            elif self.use_maximum:
                np.maximum(current, aligned, out=current)
            else:
                np.minimum(current, aligned, out=current)
        return outcome

    def _crop(self, image):
        margin_x = int(round(self.width * self.crop_fraction))
        margin_y = int(round(self.height * self.crop_fraction))
        return image[margin_y : self.height - margin_y, margin_x : self.width - margin_x]

    def _rgba(self, image, color):
        image = self._crop(image)
        if color:
            return cv2.cvtColor(image, cv2.COLOR_BGR2RGBA).ravel()
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        return cv2.cvtColor(gray, cv2.COLOR_GRAY2RGBA).ravel()

    def get_result(self, key, color, crop_fraction):
        self.crop_fraction = float(crop_fraction)
        image = self.accumulators[str(key)]
        if image is None:
            raise ValueError("No frames were accumulated for this projection.")
        return self._rgba(image, bool(color))

    def get_preview(self, key, crop_fraction, max_width=480, max_height=320):
        self.crop_fraction = float(crop_fraction)
        image = self.accumulators[str(key)]
        if image is None:
            raise ValueError("No frames were accumulated for the preview.")
        image = self._crop(image)
        ratio = min(1.0, float(max_width) / image.shape[1], float(max_height) / image.shape[0])
        if ratio < 1:
            image = cv2.resize(image, None, fx=ratio, fy=ratio, interpolation=cv2.INTER_AREA)
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        return cv2.cvtColor(gray, cv2.COLOR_GRAY2RGBA).ravel()
