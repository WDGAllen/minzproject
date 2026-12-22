"""OpenCV alignment, intensity projections, and optional motion trace review."""

import json
import math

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
            self._process_trace_aligned(aligned, int(frame_index), True)
        return outcome

    def _to_bgr(self, js_pixels):
        pixels = np.asarray(js_pixels.to_py(), dtype=np.uint8).reshape((self.height, self.width, 4))
        return cv2.cvtColor(pixels[:, :, :3], cv2.COLOR_RGB2BGR)

    def initialize_trace_background(self, js_pixels, mode, sample_count, sensitivity):
        self.trace_background_mode = "median" if str(mode) == "median" else "first"
        self.trace_background_count = max(3, min(15, int(sample_count)))
        self.trace_threshold = max(8, min(48, int(sensitivity)))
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
            self._reset_trace_tracks()
            return used_count
        self._reset_trace_tracks()
        return 1

    def _reset_trace_tracks(self):
        self.trace_tracks = {}
        self.trace_next_id = 1

    def _trace_components(self, aligned):
        if self.trace_background is None:
            raise ValueError("Finish background selection before reviewing traces.")
        difference = np.max(np.abs(aligned.astype(np.int16) - self.trace_background.astype(np.int16)), axis=2)
        high = np.maximum(self.trace_threshold, 8 + self.trace_noise.astype(np.float32) * 2.5)
        low = np.maximum(5, high * 0.58)
        strong = difference >= high
        mask = (difference >= low).astype(np.uint8)
        mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((3, 3), dtype=np.uint8))
        count, labels, stats, centroids = cv2.connectedComponentsWithStats(mask, 8)
        strong_labels = set(int(value) for value in np.unique(labels[strong]) if int(value) > 0)
        max_area = max(800, int(self.width * self.height * 0.04))
        components = []
        for label in range(1, count):
            area = int(stats[label, cv2.CC_STAT_AREA])
            if label not in strong_labels or area < 2 or area > max_area:
                continue
            x = int(stats[label, cv2.CC_STAT_LEFT])
            y = int(stats[label, cv2.CC_STAT_TOP])
            width = int(stats[label, cv2.CC_STAT_WIDTH])
            height = int(stats[label, cv2.CC_STAT_HEIGHT])
            components.append({
                "label": label,
                "x": float(centroids[label, 0]),
                "y": float(centroids[label, 1]),
                "area": area,
                "bbox": (x, y, width, height),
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

    def _process_trace_aligned(self, aligned, frame_index, composite):
        components, labels = self._trace_components(aligned)
        active = [
            track for track in self.trace_tracks.values()
            if 0 < frame_index - track["last_frame"] <= 2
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
        for _, trace_id, component_index in pairs:
            if trace_id in assigned_tracks or component_index in assigned_components:
                continue
            assigned_tracks.add(trace_id)
            assigned_components.add(component_index)
            component = components[component_index]
            track = self.trace_tracks[trace_id]
            self._append_trace_point(track, frame_index, component)
            assignment[component_index] = trace_id
        for component_index, component in enumerate(components):
            if component_index in assigned_components:
                continue
            track = self._new_trace(frame_index, component)
            assignment[component_index] = track["id"]
        if composite and self.trace_output is not None:
            for component_index, trace_id in assignment.items():
                if trace_id not in self.trace_selected:
                    continue
                component_mask = labels == components[component_index]["label"]
                self.trace_output[component_mask] = aligned[component_mask]

    def analyze_trace_frame(self, js_pixels, frame_index):
        aligned, outcome = self._align_bgr(self._to_bgr(js_pixels), int(frame_index))
        self._process_trace_aligned(aligned, int(frame_index), False)
        return outcome

    def set_selected_traces(self, selected_json):
        self.trace_selected = set(int(value) for value in json.loads(str(selected_json)))
        self.trace_output = self.trace_background.copy() if self.trace_background is not None else None
        self.trace_replay_transforms = True
        self._reset_trace_tracks()

    def process_trace_frame(self, js_pixels, frame_index):
        aligned, outcome = self._align_bgr(self._to_bgr(js_pixels), int(frame_index))
        self._process_trace_aligned(aligned, int(frame_index), True)
        return outcome

    def reset_alignment_counts(self):
        self.aligned_count = 0
        self.unmatched_count = 0

    def get_trace_review_json(self):
        traces = []
        for track in self.trace_tracks.values():
            if track["count"] < 2:
                continue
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
        traces.sort(key=lambda trace: (-trace["smoothness"], -trace["detections"], trace["id"]))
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
