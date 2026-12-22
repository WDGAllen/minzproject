"""OpenCV alignment, intensity projections, and optional motion trace review."""

import json
import math
from array import array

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
        self.trace_first = None
        self.trace_background = None
        self.trace_noise = None
        self.trace_background_mode = "first"
        self.trace_background_count = 5
        self.trace_threshold = 18
        self.trace_background_candidates = []
        self.trace_tracks = {}
        self.trace_next_id = 1
        self.trace_selected = set()
        self.trace_output = None
        self.trace_frame_transforms = {}
        self.trace_replay_transforms = False
        self.trace_search_scale = 0.5
        self.trace_search_size = (
            max(1, int(round(self.width * self.trace_search_scale))),
            max(1, int(round(self.height * self.trace_search_scale))),
        )
        self.trace_search_background = None
        self.trace_search_noise = None
        self.trace_orb = None
        self.trace_matcher = None
        self.trace_reference_kp = None
        self.trace_reference_desc = None
        self.trace_detection_records = array("I")
        self.trace_frame_detection_ranges = []
        self.trace_selected_regions = []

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

    def _match_mask(self, small):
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
        return mask

    def _align_bgr(self, bgr, frame_index=None):
        if self.trace_replay_transforms and frame_index is not None and int(frame_index) in self.trace_frame_transforms:
            recorded = self.trace_frame_transforms[int(frame_index)]
            if int(frame_index) == 0:
                return bgr, "reference"
            if recorded is None:
                self.unmatched_count += 1
                return bgr, "unmatched"
            aligned = cv2.warpAffine(
                bgr, recorded, (self.width, self.height),
                flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT,
                borderValue=(255, 255, 255),
            )
            self.aligned_count += 1
            return aligned, "aligned"
        gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
        small = cv2.resize(gray, None, fx=self.scale, fy=self.scale, interpolation=cv2.INTER_AREA)
        keypoints, descriptors = self.orb.detectAndCompute(small, self._match_mask(small))
        if self.reference_kp is None:
            self.reference_kp = keypoints
            self.reference_desc = descriptors
            if frame_index is not None and self.trace_first is not None:
                self.trace_frame_transforms[int(frame_index)] = np.array([[1, 0, 0], [0, 1, 0]], dtype=np.float32)
            return bgr, "reference"
        if frame_index == 0:
            if self.trace_first is not None:
                self.trace_frame_transforms[0] = np.array([[1, 0, 0], [0, 1, 0]], dtype=np.float32)
            return bgr, "reference"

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
            if frame_index is not None and self.trace_first is not None:
                self.trace_frame_transforms[int(frame_index)] = None
            self.unmatched_count += 1
            return bgr, "unmatched"
        if frame_index is not None and self.trace_first is not None:
            self.trace_frame_transforms[int(frame_index)] = matrix.astype(np.float32).copy()
        aligned = cv2.warpAffine(
            bgr, matrix, (self.width, self.height),
            flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT,
            borderValue=(255, 255, 255),
        )
        self.aligned_count += 1
        return aligned, "aligned"

    def process_frame(self, js_pixels, frame_index, include_trace=False):
        pixels = np.asarray(js_pixels.to_py(), dtype=np.uint8).reshape((self.height, self.width, 4))
        bgr = cv2.cvtColor(pixels[:, :, :3], cv2.COLOR_RGB2BGR)
        aligned, outcome = self._align_bgr(bgr, int(frame_index))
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
        if bool(include_trace):
            self._composite_saved_trace_regions(aligned, int(frame_index))
        return outcome

    def _to_bgr(self, js_pixels):
        pixels = np.asarray(js_pixels.to_py(), dtype=np.uint8).reshape((self.height, self.width, 4))
        return cv2.cvtColor(pixels[:, :, :3], cv2.COLOR_RGB2BGR)

    def _to_trace_bgr(self, js_pixels):
        trace_width, trace_height = self.trace_search_size
        pixels = np.asarray(js_pixels.to_py(), dtype=np.uint8).reshape((trace_height, trace_width, 4))
        return cv2.cvtColor(pixels[:, :, :3], cv2.COLOR_RGB2BGR)

    def _full_to_trace_matrix(self, matrix):
        scale_x = self.trace_search_size[0] / self.width
        scale_y = self.trace_search_size[1] / self.height
        return np.array([
            [matrix[0, 0], matrix[0, 1] * scale_x / scale_y, matrix[0, 2] * scale_x],
            [matrix[1, 0] * scale_y / scale_x, matrix[1, 1], matrix[1, 2] * scale_y],
        ], dtype=np.float32)

    def _prepare_trace_reference(self):
        self.trace_orb = cv2.ORB_create(nfeatures=900, scaleFactor=1.2, nlevels=8)
        self.trace_matcher = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True)
        trace_width, trace_height = self.trace_search_size
        reference = cv2.resize(self.trace_first, (trace_width, trace_height), interpolation=cv2.INTER_AREA)
        gray = cv2.cvtColor(reference, cv2.COLOR_BGR2GRAY)
        feature = cv2.resize(gray, None, fx=self.scale, fy=self.scale, interpolation=cv2.INTER_AREA)
        self.trace_reference_kp, self.trace_reference_desc = self.trace_orb.detectAndCompute(
            feature, self._match_mask(feature),
        )

    def _align_trace_small(self, bgr, frame_index):
        frame_index = int(frame_index)
        if frame_index == 0:
            self.trace_frame_transforms[0] = np.array([[1, 0, 0], [0, 1, 0]], dtype=np.float32)
            return bgr, "reference"

        trace_width, trace_height = self.trace_search_size
        gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
        feature = cv2.resize(gray, None, fx=self.scale, fy=self.scale, interpolation=cv2.INTER_AREA)
        keypoints, descriptors = self.trace_orb.detectAndCompute(feature, self._match_mask(feature))
        matrix = None
        if descriptors is not None and self.trace_reference_desc is not None:
            matches = sorted(self.trace_matcher.match(descriptors, self.trace_reference_desc), key=lambda match: match.distance)
            matches = matches[: min(500, len(matches))]
            if len(matches) >= 8:
                scale_x = (trace_width / self.width) * self.scale
                scale_y = (trace_height / self.height) * self.scale
                source = np.float32([keypoints[m.queryIdx].pt for m in matches])
                target = np.float32([self.trace_reference_kp[m.trainIdx].pt for m in matches])
                source[:, 0] /= scale_x
                source[:, 1] /= scale_y
                target[:, 0] /= scale_x
                target[:, 1] /= scale_y
                ransac_threshold = max(3.0, 1.5 / min(scale_x, scale_y))
                similarity, inliers = cv2.estimateAffinePartial2D(
                    source, target, method=cv2.RANSAC, ransacReprojThreshold=ransac_threshold,
                    maxIters=800, confidence=0.99, refineIters=5,
                )
                inlier_count = int(inliers.sum()) if inliers is not None else 0
                matrix = similarity
                if similarity is not None:
                    scale = float(np.hypot(similarity[0, 0], similarity[1, 0]))
                    angle = float(np.degrees(np.arctan2(similarity[1, 0], similarity[0, 0])))
                    good = inlier_count >= 6 and inlier_count / len(matches) >= 0.2
                    good = good and abs(similarity[0, 2]) <= self.width * 0.08 and abs(similarity[1, 2]) <= self.height * 0.08
                    good = good and 0.92 <= scale <= 1.08 and abs(angle) <= 8
                    if good and self.transform_model == "rigid":
                        inlier_mask = inliers.ravel().astype(bool) if inliers is not None else np.zeros(len(source), dtype=bool)
                        rigid = self._estimate_rigid_transform(source[inlier_mask], target[inlier_mask])
                        if rigid is None:
                            good = False
                        else:
                            residuals = np.linalg.norm(source[inlier_mask] @ rigid[:, :2].T + rigid[:, 2] - target[inlier_mask], axis=1)
                            good = float(np.median(residuals)) <= ransac_threshold * 1.5
                            if good:
                                matrix = rigid
                    if not good:
                        matrix = None

        if matrix is None:
            self.trace_frame_transforms[frame_index] = None
            self.unmatched_count += 1
            return bgr, "unmatched"

        self.trace_frame_transforms[frame_index] = matrix.astype(np.float32).copy()
        aligned = cv2.warpAffine(
            bgr, self._full_to_trace_matrix(matrix), (trace_width, trace_height),
            flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=(255, 255, 255),
        )
        self.aligned_count += 1
        return aligned, "aligned"

    def initialize_trace_background(self, js_pixels, mode, sample_count, sensitivity, search_scale):
        self.trace_background_mode = "median" if str(mode) == "median" else "first"
        self.trace_background_count = max(3, min(15, int(sample_count)))
        self.trace_threshold = max(8, min(48, int(sensitivity)))
        self.trace_search_scale = max(0.01, min(1.0, float(search_scale)))
        self.trace_search_size = (
            max(1, int(round(self.width * self.trace_search_scale))),
            max(1, int(round(self.height * self.trace_search_scale))),
        )
        self.trace_frame_transforms = {}
        self.trace_replay_transforms = False
        first, _ = self._align_bgr(self._to_bgr(js_pixels), 0)
        self.trace_first = first.copy()
        self.trace_background_candidates = [(0, first.copy())]
        if self.trace_background_mode == "first":
            self.trace_background = first.copy()
            self.trace_noise = np.zeros((self.height, self.width), dtype=np.uint8)
        return "reference ready"

    def collect_trace_background_sample(self, js_pixels):
        if self.trace_first is None:
            raise ValueError("Initialize the first frame before collecting background samples.")
        aligned, _ = self._align_bgr(self._to_bgr(js_pixels))
        difference = np.max(np.abs(aligned.astype(np.int16) - self.trace_first.astype(np.int16)), axis=2)
        score = int(np.count_nonzero(difference > max(12, self.trace_threshold)))
        candidates = self.trace_background_candidates
        if len(candidates) < self.trace_background_count:
            candidates.append((score, aligned.copy()))
        else:
            worst = max(range(len(candidates)), key=lambda index: candidates[index][0])
            if score < candidates[worst][0]:
                candidates[worst] = (score, aligned.copy())
        return score

    def finish_trace_background(self):
        if self.trace_first is None:
            raise ValueError("No reference frame is available for the trace background.")
        used_count = 1
        if self.trace_background_mode == "first":
            self.trace_background = self.trace_first.copy()
            self.trace_noise = np.zeros((self.height, self.width), dtype=np.uint8)
        else:
            frames = np.stack([candidate[1] for candidate in self.trace_background_candidates], axis=0)
            self.trace_background = np.median(frames, axis=0).astype(np.uint8)
            deviations = np.max(np.abs(frames.astype(np.int16) - self.trace_background[None, :, :, :].astype(np.int16)), axis=3)
            self.trace_noise = np.median(deviations, axis=0).astype(np.uint8)
            used_count = len(self.trace_background_candidates)
            self.trace_background_candidates = []
        self.trace_search_background = cv2.resize(
            self.trace_background, self.trace_search_size, interpolation=cv2.INTER_AREA,
        )
        self.trace_search_noise = cv2.resize(
            self.trace_noise, self.trace_search_size, interpolation=cv2.INTER_AREA,
        )
        self._prepare_trace_reference()
        self._reset_trace_tracks()
        return used_count

    def _reset_trace_tracks(self):
        self.trace_tracks = {}
        self.trace_next_id = 1
        self.trace_active_track_ids = set()
        self.trace_detection_records = array("I")
        self.trace_frame_detection_ranges = []
        self.trace_selected_regions = []

    def _trace_components(self, aligned):
        if self.trace_search_background is None:
            raise ValueError("Finish background selection before reviewing traces.")
        search_height, search_width = aligned.shape[:2]
        difference = np.max(np.abs(aligned.astype(np.int16) - self.trace_search_background.astype(np.int16)), axis=2)
        high = np.maximum(self.trace_threshold, 8 + self.trace_search_noise.astype(np.float32) * 2.5)
        low = np.maximum(5, high * 0.58)
        strong = difference >= high
        mask = (difference >= low).astype(np.uint8)
        mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((3, 3), dtype=np.uint8))
        count, labels, stats, centroids = cv2.connectedComponentsWithStats(mask, 8)
        strong_positions = np.flatnonzero(strong & (labels > 0))
        strong_component_labels = labels.ravel()[strong_positions]
        unique_strong_labels, first_strong_indices = np.unique(strong_component_labels, return_index=True)
        seed_positions = {
            int(label): (int(flat_index % search_width), int(flat_index // search_width))
            for label, flat_index in zip(unique_strong_labels, strong_positions[first_strong_indices])
        }
        strong_labels = set(seed_positions)
        max_area = max(200, int(search_width * search_height * 0.04))
        inverse_scale = 1.0 / self.trace_search_scale
        components = []
        for label in range(1, count):
            area = int(stats[label, cv2.CC_STAT_AREA])
            if label not in strong_labels or area < 2 or area > max_area:
                continue
            search_x = int(stats[label, cv2.CC_STAT_LEFT])
            search_y = int(stats[label, cv2.CC_STAT_TOP])
            search_component_width = int(stats[label, cv2.CC_STAT_WIDTH])
            search_component_height = int(stats[label, cv2.CC_STAT_HEIGHT])
            x = max(0, int(math.floor(search_x * inverse_scale)))
            y = max(0, int(math.floor(search_y * inverse_scale)))
            right = min(self.width, int(math.ceil((search_x + search_component_width) * inverse_scale)))
            bottom = min(self.height, int(math.ceil((search_y + search_component_height) * inverse_scale)))
            width = max(1, right - x)
            height = max(1, bottom - y)
            seed_search_x, seed_search_y = seed_positions[label]
            seed_x = min(self.width - 1, max(0, int(round((seed_search_x + 0.5) * inverse_scale - 0.5))))
            seed_y = min(self.height - 1, max(0, int(round((seed_search_y + 0.5) * inverse_scale - 0.5))))
            components.append({
                "label": label,
                "x": float(centroids[label, 0] * inverse_scale),
                "y": float(centroids[label, 1] * inverse_scale),
                "area": float(area * inverse_scale * inverse_scale),
                "bbox": (x, y, width, height),
                "seed": (seed_x, seed_y),
            })
        return components, labels

    def _new_trace(self, frame_index, component):
        trace_id = self.trace_next_id
        self.trace_next_id += 1
        x, y = component["x"], component["y"]
        track = {
            "id": trace_id,
            "first_frame": frame_index,
            "last_frame": frame_index,
            "count": 1,
            "last_x": x,
            "last_y": y,
            "last_area": component["area"],
            "vx": 0.0,
            "vy": 0.0,
            "path_length": 0.0,
            "turn_sum": 0.0,
            "turn_count": 0,
            "last_speed": 0.0,
            "speed_sum": 0.0,
            "speed_sq_sum": 0.0,
            "speed_count": 0,
            "history": [(frame_index, x, y)],
            "points": [(x, y)],
        }
        self.trace_tracks[trace_id] = track
        return track

    def _append_trace_point(self, track, frame_index, component):
        previous_x, previous_y = track["last_x"], track["last_y"]
        gap = max(1, frame_index - track["last_frame"])
        dx, dy = component["x"] - previous_x, component["y"] - previous_y
        distance = math.hypot(dx, dy)
        speed = distance / gap
        if track["last_speed"] > 0 and speed > 0:
            dot = track["vx"] * dx + track["vy"] * dy
            denom = math.hypot(track["vx"], track["vy"]) * distance
            if denom > 0:
                angle = math.acos(max(-1.0, min(1.0, dot / denom)))
                track["turn_sum"] += angle
                track["turn_count"] += 1
        track["vx"] = 0.65 * track["vx"] + 0.35 * (dx / gap)
        track["vy"] = 0.65 * track["vy"] + 0.35 * (dy / gap)
        track["last_speed"] = speed
        track["speed_sum"] += speed
        track["speed_sq_sum"] += speed * speed
        track["speed_count"] += 1
        track["path_length"] += distance
        track["last_frame"] = frame_index
        track["last_x"] = component["x"]
        track["last_y"] = component["y"]
        track["last_area"] = component["area"]
        track["count"] += 1
        track["history"].append((frame_index, component["x"], component["y"]))
        if len(track["history"]) > 3:
            track["history"].pop(0)
        track["points"].append((component["x"], component["y"]))
        if len(track["points"]) > 300:
            track["points"] = track["points"][::2]

    def _process_trace_aligned(self, aligned, frame_index):
        components, _ = self._trace_components(aligned)
        active = [
            self.trace_tracks[trace_id] for trace_id in self.trace_active_track_ids
            if trace_id in self.trace_tracks
            and 0 < frame_index - self.trace_tracks[trace_id]["last_frame"] <= 2
        ]
        pairs = []
        for track in active:
            gap = frame_index - track["last_frame"]
            predicted_x = track["last_x"] + track["vx"] * gap
            predicted_y = track["last_y"] + track["vy"] * gap
            for component_index, component in enumerate(components):
                distance = math.hypot(component["x"] - predicted_x, component["y"] - predicted_y)
                max_distance = 18 + 34 * gap + min(24, math.sqrt(component["area"]) * 1.5)
                area_ratio = max(component["area"], track["last_area"]) / max(1, min(component["area"], track["last_area"]))
                if distance <= max_distance and area_ratio <= 10:
                    cost = distance + 5 * abs(math.log(area_ratio))
                    pairs.append((cost, track["id"], component_index))
        pairs.sort(key=lambda pair: pair[0])
        assigned_tracks = set()
        assigned_components = set()
        assignment = {}
        next_active_track_ids = set()
        for _, trace_id, component_index in pairs:
            if trace_id in assigned_tracks or component_index in assigned_components:
                continue
            assigned_tracks.add(trace_id)
            assigned_components.add(component_index)
            component = components[component_index]
            track = self.trace_tracks[trace_id]
            self._append_trace_point(track, frame_index, component)
            assignment[component_index] = trace_id
            next_active_track_ids.add(trace_id)
        for track in active:
            if track["id"] not in assigned_tracks and frame_index - track["last_frame"] < 2:
                next_active_track_ids.add(track["id"])
        for component_index, component in enumerate(components):
            if component_index in assigned_components:
                continue
            track = self._new_trace(frame_index, component)
            assignment[component_index] = track["id"]
            next_active_track_ids.add(track["id"])
        self.trace_active_track_ids = next_active_track_ids
        record_start = len(self.trace_detection_records) // 7
        for component_index, trace_id in assignment.items():
            component = components[component_index]
            x, y, width, height = component["bbox"]
            seed_x, seed_y = component["seed"]
            self.trace_detection_records.extend((
                int(trace_id), int(x), int(y), int(width), int(height), int(seed_x), int(seed_y),
            ))
        record_end = len(self.trace_detection_records) // 7
        while len(self.trace_frame_detection_ranges) < frame_index:
            self.trace_frame_detection_ranges.append((record_start, record_start))
        if len(self.trace_frame_detection_ranges) == frame_index:
            self.trace_frame_detection_ranges.append((record_start, record_end))
        else:
            self.trace_frame_detection_ranges[frame_index] = (record_start, record_end)

    def analyze_trace_frame(self, js_pixels, frame_index):
        aligned, outcome = self._align_trace_small(self._to_trace_bgr(js_pixels), int(frame_index))
        self._process_trace_aligned(aligned, int(frame_index))
        return outcome

    def get_trace_difference_overlay(self, js_pixels, frame_index):
        bgr = self._to_trace_bgr(js_pixels)
        matrix = self.trace_frame_transforms.get(int(frame_index))
        if matrix is not None and int(frame_index) != 0:
            bgr = cv2.warpAffine(
                bgr, self._full_to_trace_matrix(matrix), self.trace_search_size,
                flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=(255, 255, 255),
            )
        difference = np.max(
            np.abs(bgr.astype(np.int16) - self.trace_search_background.astype(np.int16)), axis=2,
        )
        high = np.maximum(self.trace_threshold, 8 + self.trace_search_noise.astype(np.float32) * 2.5)
        low = np.maximum(5, high * 0.58)
        mask = (difference >= low).astype(np.uint8)
        mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((3, 3), dtype=np.uint8))
        overlay = np.zeros((mask.shape[0], mask.shape[1], 4), dtype=np.uint8)
        overlay[mask > 0] = (42, 178, 246, 175)
        return overlay.ravel()

    def set_selected_traces(self, selected_json):
        self.trace_selected = set(int(value) for value in json.loads(str(selected_json)))
        self.trace_output = self.trace_background.copy() if self.trace_background is not None else None
        self.trace_replay_transforms = True
        self.trace_selected_regions = [[] for _ in self.trace_frame_detection_ranges]
        records = self.trace_detection_records
        for frame_index, (start, end) in enumerate(self.trace_frame_detection_ranges):
            frame_regions = self.trace_selected_regions[frame_index]
            for record_index in range(start, end):
                offset = record_index * 7
                trace_id = records[offset]
                x = records[offset + 1]
                y = records[offset + 2]
                width = records[offset + 3]
                height = records[offset + 4]
                seed_x = records[offset + 5]
                seed_y = records[offset + 6]
                if trace_id in self.trace_selected:
                    frame_regions.append((x, y, width, height, seed_x, seed_y))

    def get_trace_candidate_at(self, frame_index, normalized_x, normalized_y):
        frame_index = int(frame_index)
        if not 0 <= frame_index < len(self.trace_frame_detection_ranges):
            return -1
        x = float(normalized_x) * self.width
        y = float(normalized_y) * self.height
        start, end = self.trace_frame_detection_ranges[frame_index]
        candidates = []
        records = self.trace_detection_records
        for record_index in range(start, end):
            offset = record_index * 7
            left = records[offset + 1]
            top = records[offset + 2]
            width = records[offset + 3]
            height = records[offset + 4]
            if left <= x <= left + width and top <= y <= top + height:
                candidates.append((width * height, records[offset]))
        return int(min(candidates)[1]) if candidates else -1

    def _composite_saved_trace_regions(self, aligned, frame_index):
        if self.trace_output is None or frame_index >= len(self.trace_selected_regions):
            return
        for x, y, width, height, seed_x, seed_y in self.trace_selected_regions[frame_index]:
            left = max(0, x - 2)
            top = max(0, y - 2)
            right = min(self.width, x + width + 2)
            bottom = min(self.height, y + height + 2)
            source_roi = aligned[top:bottom, left:right]
            background_roi = self.trace_background[top:bottom, left:right]
            difference = np.max(
                np.abs(source_roi.astype(np.int16) - background_roi.astype(np.int16)), axis=2,
            )
            high = np.maximum(self.trace_threshold, 8 + self.trace_noise[top:bottom, left:right].astype(np.float32) * 2.5)
            low = np.maximum(5, high * 0.58)
            mask = (difference >= low).astype(np.uint8)
            mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((3, 3), dtype=np.uint8))
            _, labels, _, _ = cv2.connectedComponentsWithStats(mask, 8)
            local_seed_x = seed_x - left
            local_seed_y = seed_y - top
            if not (0 <= local_seed_x < labels.shape[1] and 0 <= local_seed_y < labels.shape[0]):
                continue
            component_label = int(labels[local_seed_y, local_seed_x])
            if component_label == 0:
                strong_points = np.argwhere((difference >= high) & (labels > 0))
                if not len(strong_points):
                    continue
                nearest = np.argmin(
                    (strong_points[:, 1] + left - seed_x) ** 2 + (strong_points[:, 0] + top - seed_y) ** 2,
                )
                component_label = int(labels[strong_points[nearest, 0], strong_points[nearest, 1]])
            component_mask = labels == component_label
            output_roi = self.trace_output[top:bottom, left:right]
            output_roi[component_mask] = source_roi[component_mask]

    def process_trace_frame(self, js_pixels, frame_index):
        aligned, outcome = self._align_bgr(self._to_bgr(js_pixels), int(frame_index))
        self._composite_saved_trace_regions(aligned, int(frame_index))
        return outcome

    def reset_alignment_counts(self):
        self.aligned_count = 0
        self.unmatched_count = 0

    def get_trace_review_json(self):
        traces = []
        for track in self.trace_tracks.values():
            span = track["last_frame"] - track["first_frame"] + 1
            continuity = min(1.0, track["count"] / max(1, span))
            if track["turn_count"]:
                turn_quality = max(0.0, 1.0 - (track["turn_sum"] / track["turn_count"]) / math.pi)
            else:
                turn_quality = 0.55 if track["count"] >= 3 else 0.0
            if track["speed_count"]:
                mean_speed = track["speed_sum"] / track["speed_count"]
                variance = max(0.0, track["speed_sq_sum"] / track["speed_count"] - mean_speed * mean_speed)
                speed_quality = 1.0 - min(1.0, math.sqrt(variance) / max(1.0, mean_speed))
            else:
                speed_quality = 0.0
            quality = 100 * (0.45 * continuity + 0.35 * turn_quality + 0.20 * speed_quality)
            if track["count"] < 3:
                quality = 0.0
            if track["path_length"] < 4:
                quality *= 0.25
            traces.append({
                "id": track["id"],
                "detections": track["count"],
                "startFrame": track["first_frame"],
                "endFrame": track["last_frame"],
                "smoothness": round(quality),
                "pathLength": round(track["path_length"], 1),
                "points": [
                    [round(x / self.width, 5), round(y / self.height, 5)]
                    for x, y in track["points"]
                ],
            })
        traces.sort(key=lambda trace: (-trace["detections"], -trace["smoothness"], trace["id"]))
        return json.dumps(traces)

    def get_trace_background_rgba(self):
        if self.trace_background is None:
            raise ValueError("No trace background is available.")
        return cv2.cvtColor(self.trace_background, cv2.COLOR_BGR2RGBA).ravel()

    def get_trace_composite(self, color):
        if self.trace_output is None:
            raise ValueError("No trace composite is available.")
        return self._rgba(self.trace_output, bool(color))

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
