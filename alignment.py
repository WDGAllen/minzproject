"""OpenCV frame alignment and projection accumulation for Pyodide."""

import json

import cv2
import numpy as np


class AlignedProjection:
    def __init__(self, width, height, detect_scale, variants_json, create_maximum, mask_sky, transform_model, match_region_json):
        self.width = int(width)
        self.height = int(height)
        self.scale = float(detect_scale)
        self.create_maximum = bool(create_maximum)
        self.variants = json.loads(variants_json)
        self.mask_sky = bool(mask_sky)
        self.transform_model = str(transform_model)
        if self.transform_model not in {"rigid", "similarity"}:
            raise ValueError("Unknown alignment transform model.")
        self.match_region = json.loads(str(match_region_json))
        self.orb = cv2.ORB_create(nfeatures=900, scaleFactor=1.2, nlevels=8)
        self.matcher = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True)
        self.reference_kp = None
        self.reference_desc = None
        self.accumulators = {v["key"]: {"minimum": None, "maximum": None} for v in self.variants}
        self.aligned_count = 0
        self.unmatched_count = 0

    @staticmethod
    def _estimate_rigid_transform(src, dst):
        """Fit rotation and translation only to RANSAC inlier point pairs."""
        if len(src) < 3:
            return None
        src_center = np.mean(src, axis=0)
        dst_center = np.mean(dst, axis=0)
        covariance = (src - src_center).T @ (dst - dst_center)
        u, _, vt = np.linalg.svd(covariance)
        rotation = vt.T @ u.T
        if np.linalg.det(rotation) < 0:
            vt[-1, :] *= -1
            rotation = vt.T @ u.T
        translation = dst_center - rotation @ src_center
        return np.column_stack((rotation, translation))

    def process_frame(self, js_pixels, frame_index):
        pixels = np.asarray(js_pixels.to_py(), dtype=np.uint8).reshape((self.height, self.width, 4))
        bgr = cv2.cvtColor(pixels[:, :, :3], cv2.COLOR_RGB2BGR)
        gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
        small = cv2.resize(gray, None, fx=self.scale, fy=self.scale, interpolation=cv2.INTER_AREA)
        mask = None
        if self.match_region is not None:
            small_height, small_width = small.shape
            mask = np.zeros(small.shape, dtype=np.uint8)
            polygon = np.array(
                [
                    [
                        max(0, min(small_width - 1, int(round(float(point["x"]) * small_width)))),
                        max(0, min(small_height - 1, int(round(float(point["y"]) * small_height)))),
                    ]
                    for point in self.match_region
                ],
                dtype=np.int32,
            )
            if len(polygon) >= 3:
                cv2.fillPoly(mask, [polygon], 255)
        if self.mask_sky:
            if mask is None:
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
                    similarity_matrix, inliers = cv2.estimateAffinePartial2D(
                        src,
                        dst,
                        method=cv2.RANSAC,
                        ransacReprojThreshold=3.0,
                        maxIters=1000,
                        confidence=0.99,
                        refineIters=10,
                    )
                    inlier_count = int(inliers.sum()) if inliers is not None else 0
                    matrix = similarity_matrix
                    if similarity_matrix is not None:
                        scale = float(np.hypot(similarity_matrix[0, 0], similarity_matrix[1, 0]))
                        angle = float(np.degrees(np.arctan2(similarity_matrix[1, 0], similarity_matrix[0, 0])))
                        good = inlier_count >= 6 and inlier_count / len(matches) >= 0.2
                        good = good and abs(similarity_matrix[0, 2]) <= self.width * 0.08 and abs(similarity_matrix[1, 2]) <= self.height * 0.08
                        good = good and 0.92 <= scale <= 1.08 and abs(angle) <= 8
                        if good and self.transform_model == "rigid":
                            inlier_mask = inliers.ravel().astype(bool) if inliers is not None else np.zeros(len(src), dtype=bool)
                            rigid_matrix = self._estimate_rigid_transform(src[inlier_mask], dst[inlier_mask])
                            if rigid_matrix is None:
                                good = False
                            else:
                                rigid_src = src[inlier_mask]
                                rigid_dst = dst[inlier_mask]
                                residuals = np.linalg.norm(rigid_src @ rigid_matrix[:, :2].T + rigid_matrix[:, 2] - rigid_dst, axis=1)
                                good = float(np.median(residuals)) <= 4.5
                                if good:
                                    matrix = rigid_matrix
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
                    flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT,
                    borderValue=(255, 255, 255),
                )
                self.aligned_count += 1
                outcome = "aligned"

        for variant in self.variants:
            if int(frame_index) < variant["offset"] or (int(frame_index) - variant["offset"]) % variant["step"]:
                continue
            current = self.accumulators[variant["key"]]
            if current["minimum"] is None:
                current["minimum"] = aligned.copy()
                if self.create_maximum:
                    current["maximum"] = aligned.copy()
            else:
                np.minimum(current["minimum"], aligned, out=current["minimum"])
                if self.create_maximum:
                    np.maximum(current["maximum"], aligned, out=current["maximum"])
        return outcome

    def _rgba(self, image, color):
        if color:
            return cv2.cvtColor(image, cv2.COLOR_BGR2RGBA).ravel()
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        return cv2.cvtColor(gray, cv2.COLOR_GRAY2RGBA).ravel()

    def get_result(self, key, color, projection_kind):
        image = self.accumulators[str(key)][str(projection_kind)]
        if image is None:
            raise ValueError("No frames were accumulated for this projection.")
        return self._rgba(image, bool(color))

    def get_preview(self, key, width, height):
        image = self.accumulators[str(key)]["minimum"]
        if image is None:
            raise ValueError("No frames were accumulated for the preview.")
        image = cv2.resize(image, (int(width), int(height)), interpolation=cv2.INTER_AREA)
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        return cv2.cvtColor(gray, cv2.COLOR_GRAY2RGBA).ravel()
