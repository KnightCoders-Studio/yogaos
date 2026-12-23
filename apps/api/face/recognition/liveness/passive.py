"""Single-frame passive liveness verdicts (ARCHITECTURE §3.4).

:class:`PassiveLivenessEngine` turns one PAD model score into a :class:`LivenessResult` under the
engine's honesty rules: a missing model is ``UNCERTAIN`` (never LIVE), unusable faces are
``INSUFFICIENT_QUALITY`` (no score is reported for them), and a single-frame LIVE always carries
``requires_reverification=True`` — whether one frame is enough is a policy decision (§6).
"""

from __future__ import annotations

import logging
import math
from collections.abc import Mapping
from typing import Any, Optional

import numpy as np

from recognition.settings import Settings, get_settings
from recognition.interfaces import FaceDetection, LivenessAdapter, PassiveLivenessScore
from recognition.results import ChallengeStatus, LivenessResult, LivenessStatus, VerificationMode

logger = logging.getLogger(__name__)

#: Quality-report status meaning "do not use this face for any decision".
UNUSABLE_QUALITY_STATUS = "unusable"

# Reason codes (machine-readable, stable).
REASON_MODEL_UNAVAILABLE = "model_unavailable"
REASON_INFERENCE_ERROR = "inference_error"
REASON_FACE_TOO_SMALL = "face_too_small"
REASON_LANDMARKS_ESTIMATED = "landmarks_estimated"
REASON_QUALITY_UNUSABLE = "quality_unusable"
REASON_SCORE_ABOVE_LIVE = "live_score_above_threshold"
REASON_SCORE_BELOW_SPOOF = "live_score_below_spoof_threshold"
REASON_SCORE_BETWEEN = "score_between_thresholds"
REASON_SINGLE_FRAME = "single_frame_passive"


def quality_fields(quality_report: Any) -> tuple[Optional[str], Optional[float]]:
    """Extract ``(status, score)`` from a quality report.

    Accepts the ``QualityReport`` object of ``recognition.quality`` (attributes ``status`` and
    ``score``), a mapping with the same keys, or the legacy ``(status, score)`` tuple returned by
    ``assess_quality``. Unknown shapes yield ``(None, None)``.
    """
    if quality_report is None:
        return None, None
    if isinstance(quality_report, Mapping):
        status, score = quality_report.get("status"), quality_report.get("score")
    elif isinstance(quality_report, tuple) and len(quality_report) == 2:
        status, score = quality_report
    else:
        status = getattr(quality_report, "status", None)
        score = getattr(quality_report, "score", None)
    status_str = None if status is None else str(getattr(status, "value", status)).lower()
    score_f = None if score is None else float(score)
    return status_str, score_f


def face_size_px(detection: FaceDetection) -> int:
    """Face size used for liveness gating: the shorter side of the detector bbox."""
    _, _, w, h = detection.bbox
    return int(min(w, h))


def usability_reasons(detection: FaceDetection, quality_report: Any, settings: Settings) -> list[str]:
    """Reason codes why a face must not be used for a liveness decision (empty list = usable)."""
    reasons: list[str] = []
    if face_size_px(detection) < settings.LIVENESS_MIN_FACE_PX:
        reasons.append(REASON_FACE_TOO_SMALL)
    if detection.landmarks_estimated:
        reasons.append(REASON_LANDMARKS_ESTIMATED)
    status, _ = quality_fields(quality_report)
    if status == UNUSABLE_QUALITY_STATUS:
        reasons.append(REASON_QUALITY_UNUSABLE)
    return reasons


class PassiveLivenessEngine:
    """Single-frame passive liveness verdicts from a :class:`LivenessAdapter`.

    Args:
        adapter: PAD adapter; ``None`` or an adapter that is not loaded makes every verdict
            ``UNCERTAIN`` with reason ``model_unavailable``.
        settings: Settings override (default :func:`get_settings`).
    """

    def __init__(self, adapter: Optional[LivenessAdapter], settings: Optional[Settings] = None) -> None:
        self.adapter = adapter
        self.settings = settings or get_settings()
        self.load_error: Optional[str] = None

    @classmethod
    def from_settings(cls, settings: Optional[Settings] = None) -> "PassiveLivenessEngine":
        """Build an engine with the default MiniFASNet adapter and try to load it.

        Never raises: a load failure is logged and kept in :attr:`load_error`; the engine then
        reports ``UNCERTAIN``/``model_unavailable`` for every frame.
        """
        from recognition.adapters.minifasnet import MiniFASNetAdapter

        cfg = settings or get_settings()
        adapter = MiniFASNetAdapter(settings=cfg)
        engine = cls(adapter, cfg)
        try:
            adapter.load_model()
        except Exception as exc:
            engine.load_error = str(exc)
            logger.warning("Passive liveness model not loaded: %s", exc)
        return engine

    @property
    def available(self) -> bool:
        """True when a loaded PAD adapter is attached."""
        return self.adapter is not None and bool(self.adapter.is_loaded())

    @property
    def model_id(self) -> Optional[str]:
        """Model id of the attached adapter, if any."""
        return getattr(self.adapter, "model_id", None) if self.adapter is not None else None

    def raw_score(self, frame: np.ndarray, detection: FaceDetection) -> Optional[PassiveLivenessScore]:
        """Model score for one face, or ``None`` when the model is unavailable or inference failed.

        A score whose live/spoof values are not finite numbers is treated as an inference failure.
        No quality gating is applied here; aggregators gate frames themselves.
        """
        adapter = self.adapter
        if adapter is None or not adapter.is_loaded():
            return None
        try:
            score = adapter.score(frame, detection)
        except Exception:
            logger.exception("Passive liveness inference failed for face %s", detection.face_index)
            return None
        if not (math.isfinite(float(score.live_probability)) and math.isfinite(float(score.spoof_probability))):
            logger.error("Passive liveness model returned a non-finite score for face %s", detection.face_index)
            return None
        return score

    def evaluate(
        self,
        frame: np.ndarray,
        detection: FaceDetection,
        quality_report: Any = None,
        challenge_status: ChallengeStatus = ChallengeStatus.NOT_REQUIRED,
    ) -> LivenessResult:
        """Single-frame passive verdict for one face (ARCHITECTURE §3.4).

        Args:
            frame: Full BGR frame (PAD crops include context around the face).
            detection: The face to judge.
            quality_report: Optional quality report (see :func:`quality_fields`).
            challenge_status: Status of any active challenge, reported verbatim.
        """
        _, quality_score = quality_fields(quality_report)

        if not self.available:
            return self._result(LivenessStatus.UNCERTAIN, None, None, challenge_status, quality_score,
                                [REASON_MODEL_UNAVAILABLE])

        unusable = usability_reasons(detection, quality_report, self.settings)
        if unusable:
            return self._result(LivenessStatus.INSUFFICIENT_QUALITY, None, None, challenge_status,
                                quality_score, unusable)

        score = self.raw_score(frame, detection)
        if score is None:
            return self._result(LivenessStatus.UNCERTAIN, None, None, challenge_status, quality_score,
                                [REASON_INFERENCE_ERROR])

        live = float(score.live_probability)
        spoof = float(score.spoof_probability)
        if live >= self.settings.LIVENESS_LIVE_THRESHOLD:
            return self._result(LivenessStatus.LIVE, live, spoof, challenge_status, quality_score,
                                [REASON_SCORE_ABOVE_LIVE, REASON_SINGLE_FRAME], attack_type=score.attack_type,
                                requires_reverification=True, frames=1)
        if live <= self.settings.LIVENESS_SPOOF_THRESHOLD:
            return self._result(LivenessStatus.SPOOF, None, spoof, challenge_status, quality_score,
                                [REASON_SCORE_BELOW_SPOOF], attack_type=score.attack_type, frames=1)
        return self._result(LivenessStatus.UNCERTAIN, None, spoof, challenge_status, quality_score,
                            [REASON_SCORE_BETWEEN], frames=1)

    def _result(
        self,
        status: LivenessStatus,
        confidence: Optional[float],
        spoof: Optional[float],
        challenge_status: ChallengeStatus,
        quality_score: Optional[float],
        reasons: list[str],
        *,
        attack_type: Optional[str] = None,
        requires_reverification: bool = False,
        frames: int = 0,
    ) -> LivenessResult:
        return LivenessResult(
            liveness_status=status,
            liveness_confidence=confidence,
            spoof_probability=spoof,
            attack_type=attack_type,
            verification_mode=VerificationMode.PASSIVE,
            challenge_status=challenge_status,
            face_quality=quality_score,
            requires_reverification=requires_reverification,
            reasons=reasons,
            model_id=self.model_id if self.available else None,
            frames_evaluated=frames,
        )
