"""Per-track multi-frame passive liveness (ARCHITECTURE §3.5).

:class:`TemporalLivenessAggregator` keeps a rolling window of per-frame PAD scores and landmark
geometry for ONE tracked face and produces a ``PASSIVE_TEMPORAL`` :class:`LivenessResult`:

* fewer than ``LIVENESS_TEMPORAL_MIN_FRAMES`` usable frames -> ``VERIFICATION_REQUIRED``
  (or ``INSUFFICIENT_QUALITY`` when enough frames arrived but too few were usable);
* no PAD scores at all (model missing) -> ``UNCERTAIN`` / ``model_unavailable``;
* spoof-frame ratio > ``LIVENESS_TEMPORAL_MAX_SPOOF_RATIO`` and median live score <=
  ``LIVENESS_SPOOF_THRESHOLD`` -> ``SPOOF``;
* median live score >= ``LIVENESS_LIVE_THRESHOLD``, spoof ratio within bounds **and** non-rigid
  facial motion (or a model-measured blink) -> ``LIVE``; without motion evidence -> ``UNCERTAIN``
  (``no_non_rigid_motion``) — never SPOOF on that cue alone;
* anything else -> ``UNCERTAIN``.

Non-rigid motion cue
--------------------
Per frame we compute the scale-free geometry vector ``g`` of the 5 landmarks:
``[|Reye-nose|, |Leye-nose|, |nose-mouthR|, |nose-mouthL|, |mouthR-mouthL|] / |Reye-Leye|``
(the eye-eye distance is the normaliser, so its own ratio is identically 1 and is omitted).
Translation, in-plane rotation and scaling — i.e. a photo slid, turned or brought closer in front
of the camera — leave ``g`` unchanged; expressions, speech and head rotation of a real 3D face
change it. Evidence is present when the standard deviation of at least one component across the
window exceeds :func:`non_rigid_floor`, which is the larger of :data:`NON_RIGID_MOTION_STD_FLOOR`
and the spread expected from detector landmark noise alone at the observed face size.

Known limit: tilting a flat photo out of plane also changes ``g`` through foreshortening, so this
cue raises the bar for rigid replays but is not proof of liveness on its own; it is only ever
combined with a high PAD score. Floors are uncalibrated defaults (see benchmarks/).
"""

from __future__ import annotations

import logging
import math
import statistics
from collections import deque
from dataclasses import dataclass
from typing import Any, Optional

import numpy as np

from recognition.settings import Settings, get_settings
from recognition.interfaces import FaceDetection, PassiveLivenessScore
from recognition.liveness.passive import (
    REASON_MODEL_UNAVAILABLE,
    REASON_SCORE_BETWEEN,
    quality_fields,
    usability_reasons,
)
from recognition.results import ChallengeStatus, LivenessResult, LivenessStatus, VerificationMode

logger = logging.getLogger(__name__)

#: Minimum std of a normalised geometry component that counts as non-rigid motion.
NON_RIGID_MOTION_STD_FLOOR = 0.01
#: Assumed per-coordinate landmark jitter of the detector on a static face (pixels, 1 sigma).
LANDMARK_NOISE_PX = 0.5
#: Required margin of the observed spread over the spread explained by landmark noise alone.
NOISE_MARGIN = 1.5
#: Minimum frames with geometry needed to assess non-rigid motion.
MIN_GEOMETRY_FRAMES = 3
#: A blink is observed when mean eye openness drops below this fraction of its window median.
BLINK_CLOSED_RATIO = 0.5
#: Minimum eye-openness measurements needed to assess a blink.
MIN_EYE_SAMPLES = 3

REASON_INSUFFICIENT_FRAMES = "insufficient_frames"
REASON_INSUFFICIENT_USABLE_FRAMES = "insufficient_usable_frames"
REASON_SPOOF_MAJORITY = "spoof_frame_ratio_exceeded"
REASON_NO_NON_RIGID_MOTION = "no_non_rigid_motion"
REASON_NON_RIGID_MOTION = "non_rigid_motion"
REASON_BLINK_OBSERVED = "blink_observed"
REASON_MEDIAN_ABOVE_LIVE = "median_live_score_above_threshold"


def landmark_geometry(landmarks: np.ndarray) -> Optional[np.ndarray]:
    """Scale/translation/rotation-invariant geometry vector (see module docstring).

    Returns ``None`` for malformed or degenerate landmarks.
    """
    pts = np.asarray(landmarks, dtype=np.float64)
    if pts.shape != (5, 2) or not np.all(np.isfinite(pts)):
        return None
    iod = float(np.linalg.norm(pts[1] - pts[0]))
    if iod < 1.0:
        return None
    pairs = ((0, 2), (1, 2), (2, 3), (2, 4), (3, 4))
    return np.array([np.linalg.norm(pts[a] - pts[b]) for a, b in pairs], dtype=np.float64) / iod


def non_rigid_floor(inter_ocular_px: float, landmark_noise_px: float = LANDMARK_NOISE_PX) -> float:
    """Std floor for non-rigid evidence at a given inter-ocular distance (pixels).

    I.i.d. landmark noise ``s`` px perturbs a distance by about ``sqrt(2)*s`` px, i.e. a ratio by
    ``sqrt(2)*s/IOD``; we require :data:`NOISE_MARGIN` times that, and never less than
    :data:`NON_RIGID_MOTION_STD_FLOOR`.
    """
    if inter_ocular_px <= 0:
        return math.inf
    noise = NOISE_MARGIN * math.sqrt(2.0) * float(landmark_noise_px) / inter_ocular_px
    return max(NON_RIGID_MOTION_STD_FLOOR, noise)


@dataclass
class _FrameRecord:
    timestamp: float
    live: Optional[float]
    spoof: Optional[float]
    model_id: Optional[str]
    unusable: list[str]
    geometry: Optional[np.ndarray]
    inter_ocular_px: Optional[float]
    quality: Optional[float]
    eye_openness: Optional[float]

    @property
    def usable_scored(self) -> bool:
        return self.live is not None and not self.unusable


class TemporalLivenessAggregator:
    """Rolling-window passive liveness for one face track.

    Not thread-safe: one aggregator belongs to one track, updated by one camera worker.

    Args:
        settings: Settings override (default :func:`get_settings`).
    """

    def __init__(self, settings: Optional[Settings] = None) -> None:
        self.settings = settings or get_settings()
        self._frames: deque[_FrameRecord] = deque(maxlen=max(1, int(self.settings.LIVENESS_TEMPORAL_WINDOW)))

    def __len__(self) -> int:
        return len(self._frames)

    def reset(self) -> None:
        """Drop all evidence (e.g. when a track is re-identified or restarted)."""
        self._frames.clear()

    def add(
        self,
        score: Optional[PassiveLivenessScore],
        detection: FaceDetection,
        quality_report: Any,
        timestamp: float,
        eye_openness: Optional[tuple[float, float]] = None,
    ) -> None:
        """Append one frame of evidence.

        Args:
            score: PAD score for this face, or ``None`` when the model is unavailable/failed.
            detection: The face detection (bbox + landmarks) in this frame.
            quality_report: Quality report for the face (see ``passive.quality_fields``).
            timestamp: Frame capture time (seconds).
            eye_openness: ``(left, right)`` from a loaded ``EyeStateAdapter``, else ``None``.
        """
        unusable = usability_reasons(detection, quality_report, self.settings)
        geometry = None if detection.landmarks_estimated else landmark_geometry(detection.landmarks)
        iod = None
        if geometry is not None:
            pts = np.asarray(detection.landmarks, dtype=np.float64)
            iod = float(np.linalg.norm(pts[1] - pts[0]))
        _, quality = quality_fields(quality_report)
        if score is not None and not (math.isfinite(float(score.live_probability))
                                      and math.isfinite(float(score.spoof_probability))):
            logger.error("Ignoring non-finite PAD score in temporal window")
            score = None
        eye = None
        if eye_openness is not None:
            left, right = (float(v) for v in eye_openness)
            if math.isfinite(left) and math.isfinite(right):
                eye = (left + right) / 2.0
        self._frames.append(
            _FrameRecord(
                timestamp=float(timestamp),
                live=None if score is None else float(score.live_probability),
                spoof=None if score is None else float(score.spoof_probability),
                model_id=None if score is None else (score.model_id or None),
                unusable=unusable,
                geometry=geometry,
                inter_ocular_px=iod,
                quality=quality,
                eye_openness=eye,
            )
        )

    def verdict(self, challenge_status: ChallengeStatus = ChallengeStatus.NOT_REQUIRED) -> LivenessResult:
        """Current ``PASSIVE_TEMPORAL`` verdict for the window (ARCHITECTURE §3.5).

        Args:
            challenge_status: Reported verbatim (CCTV callers pass ``UNAVAILABLE``).
        """
        s = self.settings
        frames = list(self._frames)
        min_frames = max(1, int(s.LIVENESS_TEMPORAL_MIN_FRAMES))

        if frames and all(f.live is None for f in frames):
            return self._result(LivenessStatus.UNCERTAIN, None, None, challenge_status, None,
                                [REASON_MODEL_UNAVAILABLE], 0, None)

        usable = [f for f in frames if f.usable_scored]
        model_id = next((f.model_id for f in reversed(usable) if f.model_id), None)
        if len(usable) < min_frames:
            if len(frames) >= min_frames:
                reasons = [REASON_INSUFFICIENT_USABLE_FRAMES]
                for f in frames:
                    reasons.extend(r for r in f.unusable if r not in reasons)
                return self._result(LivenessStatus.INSUFFICIENT_QUALITY, None, None, challenge_status, None,
                                    reasons, len(usable), model_id)
            return self._result(LivenessStatus.VERIFICATION_REQUIRED, None, None, challenge_status, None,
                                [REASON_INSUFFICIENT_FRAMES], len(usable), model_id)

        lives = [f.live for f in usable if f.live is not None]
        spoofs = [f.spoof for f in usable if f.spoof is not None]
        median_live = float(statistics.median(lives))
        median_spoof = float(statistics.median(spoofs))
        spoof_ratio = sum(1 for v in lives if v <= s.LIVENESS_SPOOF_THRESHOLD) / len(lives)
        qualities = [f.quality for f in usable if f.quality is not None]
        face_quality = float(statistics.median(qualities)) if qualities else None
        n = len(usable)

        if spoof_ratio > s.LIVENESS_TEMPORAL_MAX_SPOOF_RATIO and median_live <= s.LIVENESS_SPOOF_THRESHOLD:
            return self._result(LivenessStatus.SPOOF, None, median_spoof, challenge_status, face_quality,
                                [REASON_SPOOF_MAJORITY], n, model_id)

        if median_live >= s.LIVENESS_LIVE_THRESHOLD and spoof_ratio <= s.LIVENESS_TEMPORAL_MAX_SPOOF_RATIO:
            evidence: list[str] = []
            if self._non_rigid_motion(usable, self._landmark_noise_px()):
                evidence.append(REASON_NON_RIGID_MOTION)
            if self._blink_observed(usable):
                evidence.append(REASON_BLINK_OBSERVED)
            if evidence:
                return self._result(LivenessStatus.LIVE, median_live, median_spoof, challenge_status, face_quality,
                                    [REASON_MEDIAN_ABOVE_LIVE, *evidence], n, model_id)
            return self._result(LivenessStatus.UNCERTAIN, None, median_spoof, challenge_status, face_quality,
                                [REASON_NO_NON_RIGID_MOTION], n, model_id)

        reasons = []
        if spoof_ratio > s.LIVENESS_TEMPORAL_MAX_SPOOF_RATIO:
            reasons.append(REASON_SPOOF_MAJORITY)
        if s.LIVENESS_SPOOF_THRESHOLD < median_live < s.LIVENESS_LIVE_THRESHOLD:
            reasons.append(REASON_SCORE_BETWEEN)
        return self._result(LivenessStatus.UNCERTAIN, None, median_spoof, challenge_status, face_quality,
                            reasons, n, model_id)

    def _landmark_noise_px(self) -> float:
        """Assumed detector landmark jitter (embedded-engine setting ``LIVENESS_LANDMARK_NOISE_PX``)."""
        value = getattr(self.settings, "LIVENESS_LANDMARK_NOISE_PX", LANDMARK_NOISE_PX)
        try:
            value = float(value)
        except (TypeError, ValueError):
            return LANDMARK_NOISE_PX
        return value if math.isfinite(value) and value > 0 else LANDMARK_NOISE_PX

    @staticmethod
    def _non_rigid_motion(frames: list[_FrameRecord], landmark_noise_px: float = LANDMARK_NOISE_PX) -> bool:
        geoms = [f.geometry for f in frames if f.geometry is not None and f.inter_ocular_px]
        if len(geoms) < MIN_GEOMETRY_FRAMES:
            return False
        iods = [f.inter_ocular_px for f in frames if f.geometry is not None and f.inter_ocular_px]
        floor = non_rigid_floor(float(statistics.median(iods)), landmark_noise_px)
        spread = np.std(np.stack(geoms), axis=0)
        logger.debug("geometry std=%s floor=%.4f", np.round(spread, 4).tolist(), floor)
        return bool(np.any(spread > floor))

    @staticmethod
    def _blink_observed(frames: list[_FrameRecord]) -> bool:
        values = [f.eye_openness for f in frames if f.eye_openness is not None]
        if len(values) < MIN_EYE_SAMPLES:
            return False
        median = float(statistics.median(values))
        return median > 0 and min(values) < BLINK_CLOSED_RATIO * median

    @staticmethod
    def _result(
        status: LivenessStatus,
        confidence: Optional[float],
        spoof: Optional[float],
        challenge_status: ChallengeStatus,
        face_quality: Optional[float],
        reasons: list[str],
        frames: int,
        model_id: Optional[str],
    ) -> LivenessResult:
        return LivenessResult(
            liveness_status=status,
            liveness_confidence=confidence,
            spoof_probability=spoof,
            attack_type=None,
            verification_mode=VerificationMode.PASSIVE_TEMPORAL,
            challenge_status=challenge_status,
            face_quality=face_quality,
            requires_reverification=False,
            reasons=reasons,
            model_id=model_id,
            frames_evaluated=frames,
        )
