"""Face image quality assessment (ARCHITECTURE §3.3).

Two entry points:

* :func:`assess_quality` — legacy photometric score of an aligned/cropped face (signature kept).
* :func:`assess_face_quality` — full :class:`QualityReport` combining the aligned crop's
  photometrics with information only available from the original frame: face pixel size (bbox),
  detector confidence, head pose (yaw/pitch) and whether landmarks were estimated.

Scoring of :func:`assess_face_quality` (deterministic):

    component scores in [0, 1]
      sharpness   = clamp(laplacian_var / 250)
      exposure    = 0.6 * clamp(1 - |mean - 128| / 128) + 0.4 * clamp(std / 60)
      size        = 0.5 + 0.5 * clamp((face_px - MIN_FACE_SIZE_PX) / (112 - MIN_FACE_SIZE_PX))
      confidence  = clamp(detector confidence)
      pose        = clamp(1 - max(|yaw| / 45, |pitch| / 30))

    score = weighted mean with WEIGHTS below; when pose is unknown its weight is dropped and the
            remaining weights are renormalised (reason ``pose_unknown``).
    landmarks_estimated -> score * 0.5, status at best 'poor', and pose treated as unknown (pose
            from template landmarks would be fabricated).
    Hard gates (face below MIN_FACE_SIZE_PX, extreme exposure, |yaw| > 60, |pitch| > 45)
            -> status 'unusable' and score capped at 0.15.

    status: good >= 0.70 (and laplacian_var >= 100) · acceptable >= 0.45 · poor >= 0.20 · else unusable
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Optional, Tuple

import cv2
import numpy as np

from recognition.settings import get_settings
from recognition.interfaces import FaceDetection

logger = logging.getLogger(__name__)

WEIGHTS: dict[str, float] = {
    "sharpness": 0.30,
    "exposure": 0.20,
    "size": 0.20,
    "confidence": 0.15,
    "pose": 0.15,
}
ESTIMATED_LANDMARKS_FACTOR = 0.5
HARD_GATE_SCORE_CAP = 0.15
YAW_SOFT_LIMIT_DEG = 45.0
PITCH_SOFT_LIMIT_DEG = 30.0
YAW_HARD_LIMIT_DEG = 60.0
PITCH_HARD_LIMIT_DEG = 45.0
REFERENCE_FACE_PX = 112  # aligned template size; faces at/above this get full size score
SHARPNESS_REF_VAR = 250.0
GOOD_MIN_SHARPNESS = 100.0
ACCEPTABLE_MIN_SHARPNESS = 40.0


@dataclass
class QualityReport:
    """Quality verdict for one detected face.

    ``score`` is a heuristic quality index in [0, 1], not a probability.
    ``yaw``/``pitch`` are degrees, ``None`` when head pose could not be estimated.
    """

    score: float
    status: str  # 'good' | 'acceptable' | 'poor' | 'unusable'
    reasons: list[str] = field(default_factory=list)
    face_px: int = 0
    sharpness: float = 0.0
    brightness: float = 0.0
    yaw: Optional[float] = None
    pitch: Optional[float] = None

    @property
    def usable(self) -> bool:
        """False only for 'unusable' faces."""
        return self.status != "unusable"


def _clamp(v: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return float(max(lo, min(hi, v)))


def _gray(image: np.ndarray) -> np.ndarray:
    return cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) if image.ndim == 3 else image


def _status_for(score: float, laplacian_var: float) -> str:
    if score >= 0.70 and laplacian_var >= GOOD_MIN_SHARPNESS:
        return "good"
    if score >= 0.45 and laplacian_var >= ACCEPTABLE_MIN_SHARPNESS:
        return "acceptable"
    if score >= 0.20:
        return "poor"
    return "unusable"


def assess_quality(face_image: np.ndarray) -> Tuple[str, float]:
    """Legacy photometric quality of an aligned or cropped face.

    Args:
        face_image: Aligned or cropped face image (BGR or gray).

    Returns:
        ``(status, score)`` with status in good|acceptable|poor|unusable and score in [0, 1].
    """
    if face_image is None or face_image.size == 0:
        return "unusable", 0.0
    h, w = face_image.shape[:2]
    if h < 60 or w < 60:
        return "unusable", 0.0

    gray = _gray(face_image)
    mean_val = float(np.mean(gray))
    std_val = float(np.std(gray))
    if mean_val < 15.0 or mean_val > 245.0 or std_val < 5.0:
        return "unusable", 0.05

    laplacian_var = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    sharpness_score = min(1.0, laplacian_var / SHARPNESS_REF_VAR)
    illumination_score = max(0.0, 1.0 - abs(mean_val - 128.0) / 128.0)
    contrast_score = min(1.0, std_val / 60.0)
    resolution_score = 0.5 + 0.5 * min(1.0, (min(h, w) - 60) / 52.0)

    score = 0.45 * sharpness_score + 0.25 * illumination_score + 0.20 * contrast_score + 0.10 * resolution_score
    score = round(_clamp(score), 4)
    return _status_for(score, laplacian_var), score


def _head_pose(detection: FaceDetection, frame_shape: tuple[int, ...]) -> Optional[tuple[float, float]]:
    """(yaw, pitch) in degrees, or None when the head-pose module/estimate is unavailable."""
    try:
        from recognition.headpose import estimate_head_pose
    except ImportError:
        logger.debug("recognition.headpose unavailable; pose treated as unknown")
        return None
    try:
        pose = estimate_head_pose(detection.landmarks, (int(frame_shape[0]), int(frame_shape[1])))
    except (ValueError, cv2.error) as exc:
        logger.warning("Head-pose estimation failed; pose treated as unknown: %s", exc)
        return None
    if pose is None:
        return None
    yaw, pitch, _roll = pose
    return float(yaw), float(pitch)


def assess_face_quality(
    frame: np.ndarray,
    detection: FaceDetection,
    aligned: Optional[np.ndarray] = None,
) -> QualityReport:
    """Assess one detected face using the frame, its detection and (optionally) its aligned crop.

    Args:
        frame: Full BGR frame the detection refers to.
        detection: Face detection in ``frame`` coordinates.
        aligned: 112x112 aligned crop; computed from ``frame`` when omitted.

    Returns:
        QualityReport (see module docstring for the scoring rules).
    """
    settings = get_settings()
    min_px = int(settings.MIN_FACE_SIZE_PX)
    if aligned is None:
        from recognition.alignment import align_face_112

        aligned = align_face_112(frame, detection.landmarks)

    reasons: list[str] = []
    hard_fail = False

    face_px = int(min(detection.bbox[2], detection.bbox[3]))
    gray = _gray(aligned)
    brightness = float(np.mean(gray))
    contrast = float(np.std(gray))
    sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())

    if face_px < min_px:
        reasons.append("face_too_small")
        hard_fail = True
    if brightness < 15.0 or brightness > 245.0 or contrast < 5.0:
        reasons.append("extreme_exposure")
        hard_fail = True

    components: dict[str, float] = {
        "sharpness": _clamp(sharpness / SHARPNESS_REF_VAR),
        "exposure": 0.6 * _clamp(1.0 - abs(brightness - 128.0) / 128.0) + 0.4 * _clamp(contrast / 60.0),
        "size": 0.5 + 0.5 * _clamp((face_px - min_px) / float(max(1, REFERENCE_FACE_PX - min_px)))
        if face_px >= min_px else 0.0,
        "confidence": _clamp(detection.confidence),
    }
    if components["sharpness"] < ACCEPTABLE_MIN_SHARPNESS / SHARPNESS_REF_VAR:
        reasons.append("blurry")
    if components["exposure"] < 0.5:
        reasons.append("poor_exposure")
    if detection.confidence < settings.DETECTOR_MIN_CONFIDENCE:
        reasons.append("low_detector_confidence")

    yaw: Optional[float] = None
    pitch: Optional[float] = None
    # Pose from template-estimated landmarks would just echo the template (a fabricated "frontal"
    # pose), so it is reported as unknown instead.
    pose = None if detection.landmarks_estimated else _head_pose(detection, frame.shape)
    if pose is None:
        reasons.append("pose_unknown")
    else:
        yaw, pitch = pose
        components["pose"] = _clamp(1.0 - max(abs(yaw) / YAW_SOFT_LIMIT_DEG, abs(pitch) / PITCH_SOFT_LIMIT_DEG))
        if abs(yaw) > YAW_HARD_LIMIT_DEG or abs(pitch) > PITCH_HARD_LIMIT_DEG:
            reasons.append("extreme_pose")
            hard_fail = True
        elif components["pose"] < 0.5:
            reasons.append("off_frontal_pose")

    total_weight = sum(WEIGHTS[k] for k in components)
    score = sum(WEIGHTS[k] * v for k, v in components.items()) / total_weight

    if detection.landmarks_estimated:
        reasons.append("landmarks_estimated")
        score *= ESTIMATED_LANDMARKS_FACTOR

    if hard_fail:
        score = min(score, HARD_GATE_SCORE_CAP)
        status = "unusable"
    else:
        status = _status_for(score, sharpness)
        if detection.landmarks_estimated and status in ("good", "acceptable"):
            status = "poor"

    return QualityReport(
        score=round(_clamp(score), 4),
        status=status,
        reasons=reasons,
        face_px=face_px,
        sharpness=round(sharpness, 2),
        brightness=round(brightness, 2),
        yaw=None if yaw is None else round(yaw, 2),
        pitch=None if pitch is None else round(pitch, 2),
    )
