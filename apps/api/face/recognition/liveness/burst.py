"""Zero-step passive burst liveness (scanner attendance without any user action).

The scanner captures a short burst (6-10 frames, ~120-200 ms apart) while the person just stands
in front of the camera and sends it in ONE request. :func:`evaluate_burst` turns the per-frame
evidence of that burst into one ``PASSIVE_TEMPORAL`` :class:`LivenessResult` plus an identity
verdict, using only signals a standing person produces by themselves:

* **PAD consistency (primary signal).** The MiniFASNet ensemble scores every frame. LIVE needs
  the median live score >= ``LIVENESS_BURST_LIVE_THRESHOLD``, at least
  ``LIVENESS_BURST_MIN_LIVE_RATIO`` of the frames above that bar and at most
  ``LIVENESS_BURST_MAX_SPOOF_RATIO`` of them at/below ``LIVENESS_SPOOF_THRESHOLD``.
* **Genuine camera frames.** Frames whose face crop is pixel-identical (or within
  ``LIVENESS_BURST_FROZEN_MAD`` grey levels) to an earlier frame of the burst are a frozen feed
  or a resent still: they are not counted. Too few distinct frames -> ``UNCERTAIN`` /
  ``frozen_feed`` (the scanner retries; nothing is marked).
* **Not one still image.** Native-resolution differences cannot tell a live camera from one still
  image re-encoded per frame (JPEG q85 vs q70 already differs by ~4 grey levels, the same as real
  sensor noise). So the face region is also compared on small (24x24, mean-removed) thumbnails at
  a FIXED position: JPEG / brightness / sensor noise average out there (re-encoded still, even
  with sigma-6 noise added: <= 0.45) while the sub-pixel sway of a standing person does not
  (0.25 px -> ~1.4). A burst whose largest thumbnail difference stays below
  ``LIVENESS_BURST_STILL_SPREAD`` -> ``UNCERTAIN`` / ``static_image``. Frames of different sizes
  in one burst -> ``UNCERTAIN`` / ``frame_size_mismatch`` (the scanner never sends that).
* **Not a replay.** Thumbnails of every eligible burst are remembered per enrolled person
  (``LIVENESS_BURST_REPLAY_TTL_S``); a later burst whose frames match them ->
  ``UNCERTAIN`` / ``replayed_frames`` (the hotel backend treats it as an attack).
* **One face track, one identity.** The primary face must stay in place across the burst (bbox
  IoU), and the identified frames must agree on one enrolled person.
* **Non-rigid motion (supporting signal only).** The temporal module's landmark-geometry cue
  lowers the live bar by ``LIVENESS_BURST_MOTION_RELAX`` when present; its absence never blocks
  a consistently high PAD burst (a person standing still produces no measurable non-rigid motion
  in 1-2 s, which is why the old per-frame session needed ~27 s).

SPOOF keeps the temporal semantics: a majority of frames at/below the spoof threshold and a
median at/below it. A missing PAD model is ``UNCERTAIN`` / ``model_unavailable`` (fail closed).

Known limits: the PAD model detects print/screen *recapture* and its thresholds are uncalibrated
defaults. Frames injected digitally by someone with a scanner login (a still image warped
slightly differently per frame, or a genuine burst re-warped before replaying it) are not
recaptures and pass the still/replay checks; nothing in a zero-step passive flow proves liveness
against that. Deployments where it matters enable the active head-turn challenge
(``FACE_LIVENESS_REQUIRE_HEAD_TURN``). Client timestamps are not a freshness control (they are
optional and client-supplied); the replay store is.
"""

from __future__ import annotations

import math
import statistics
from collections import Counter
from dataclasses import dataclass, field
from typing import Any, Optional, Sequence

import numpy as np

from recognition.settings import Settings, get_settings
from recognition.liveness.passive import REASON_MODEL_UNAVAILABLE, REASON_SCORE_BETWEEN
from recognition.liveness.temporal import MIN_GEOMETRY_FRAMES, non_rigid_floor
from recognition.results import (
    ChallengeStatus,
    LivenessResult,
    LivenessStatus,
    RecognitionStatus,
    VerificationMode,
)

# Reason / retry codes (stable, machine-readable).
REASON_NO_FACE = "no_face"
REASON_FROZEN_FEED = "frozen_feed"
REASON_INSUFFICIENT_FRAMES = "insufficient_frames"
REASON_INSUFFICIENT_USABLE_FRAMES = "insufficient_usable_frames"
REASON_TRACK_BROKEN = "track_broken"
REASON_SPAN_EXCEEDED = "burst_span_exceeded"
REASON_SPOOF_MAJORITY = "spoof_frame_ratio_exceeded"
REASON_PAD_INCONSISTENT = "pad_inconsistent"
REASON_PAD_CONSISTENT = "burst_pad_consistent"
REASON_NON_RIGID_MOTION = "non_rigid_motion"
REASON_IDENTITY_MIXED = "identity_mixed"
REASON_IDENTITY_UNSTABLE = "identity_unstable"
REASON_UNKNOWN_FACE = "unknown_face"
REASON_STATIC_IMAGE = "static_image"
REASON_FRAME_SIZE_MISMATCH = "frame_size_mismatch"
REASON_REPLAYED = "replayed_frames"

#: Bbox IoU between consecutive primary faces below which the burst is not one face track.
BURST_TRACK_IOU = 0.3


@dataclass
class BurstFrame:
    """Evidence of the primary face of one burst frame (built by the service layer)."""

    index: int
    timestamp: float
    faces_detected: int
    bbox: Optional[tuple[int, int, int, int]] = None
    live: Optional[float] = None
    spoof: Optional[float] = None
    model_id: Optional[str] = None
    unusable: list[str] = field(default_factory=list)
    quality: Optional[float] = None
    geometry: Optional[np.ndarray] = None
    inter_ocular_px: Optional[float] = None
    #: ``person:<id>`` | ``~unknown`` | ``~ambiguous`` | ``None`` (not identified / unusable)
    identity: Optional[str] = None
    #: Same camera image as an earlier frame of the burst (frozen feed / resent still).
    frozen: bool = False
    #: Smallest face-crop mean-abs-difference to any earlier frame (None for the first frame).
    min_mad: Optional[float] = None

    @property
    def has_face(self) -> bool:
        return self.bbox is not None

    @property
    def usable(self) -> bool:
        return self.has_face and self.live is not None and not self.unusable and not self.frozen


@dataclass
class BurstVerdict:
    liveness: LivenessResult
    identity_status: Optional[RecognitionStatus]
    person_id: Optional[str]
    retry_reason: Optional[str]
    stats: dict[str, Any]


def rejected_burst(reason: str, frames: int, status: LivenessStatus = LivenessStatus.UNCERTAIN,
                   stats: Optional[dict[str, Any]] = None) -> BurstVerdict:
    """A burst refused before (or regardless of) per-frame evidence: one reason, nothing marked."""
    lr = LivenessResult(
        liveness_status=status, liveness_confidence=None, spoof_probability=None, attack_type=None,
        verification_mode=VerificationMode.PASSIVE_TEMPORAL, challenge_status=ChallengeStatus.UNAVAILABLE,
        face_quality=None, requires_reverification=False, reasons=[reason], model_id=None, frames_evaluated=0)
    base = {"frames": frames, "frames_with_face": 0, "usable_frames": 0, "frozen_frames": 0,
            "multi_face_frames": 0, "min_frame_mad": None, "span_s": None, "pad_median": None,
            "pad_min": None, "pad_max": None, "live_ratio": None, "spoof_ratio": None,
            "motion_score": None, "live_threshold_applied": None, "still_spread": None,
            "replay_matches": None, "identity_votes": {}}
    base.update(stats or {})
    return BurstVerdict(lr, None, None, reason, base)


def _iou(a: Sequence[float], b: Sequence[float]) -> float:
    ax, ay, aw, ah = (float(v) for v in a)
    bx, by, bw, bh = (float(v) for v in b)
    ix = max(0.0, min(ax + aw, bx + bw) - max(ax, bx))
    iy = max(0.0, min(ay + ah, by + bh) - max(ay, by))
    inter = ix * iy
    union = aw * ah + bw * bh - inter
    return inter / union if union > 0 else 0.0


def motion_score(frames: Sequence[BurstFrame], landmark_noise_px: float) -> Optional[float]:
    """Largest landmark-geometry std across the frames divided by the non-rigid noise floor.

    > 1 means non-rigid facial motion beyond detector jitter; ``None`` when too few frames carry
    landmarks.
    """
    geoms = [f.geometry for f in frames if f.geometry is not None and f.inter_ocular_px]
    if len(geoms) < MIN_GEOMETRY_FRAMES:
        return None
    iods = [float(f.inter_ocular_px) for f in frames if f.geometry is not None and f.inter_ocular_px]
    floor = non_rigid_floor(float(statistics.median(iods)), landmark_noise_px)
    if not math.isfinite(floor) or floor <= 0:
        return None
    spread = np.std(np.stack(geoms), axis=0)
    return float(np.max(spread) / floor)


def _identity(frames: Sequence[BurstFrame], settings: Settings) -> tuple[Optional[RecognitionStatus],
                                                                         Optional[str], Optional[str],
                                                                         dict[str, int]]:
    """(status, person_id, retry_reason, votes) over the identified frames of the burst."""
    keys = [f.identity for f in frames if f.has_face and not f.frozen and f.identity is not None]
    votes = dict(Counter(keys))
    if not keys:
        return None, None, None, votes
    persons = {k for k in keys if k.startswith("person:")}
    if len(persons) > 1:
        return RecognitionStatus.AMBIGUOUS, None, REASON_IDENTITY_MIXED, votes
    need = max(2, math.ceil(float(settings.LIVENESS_BURST_MIN_IDENTITY_RATIO) * len(keys)))
    if persons:
        (key,) = persons
        if votes[key] >= need:
            return RecognitionStatus.MATCHED, key.split(":", 1)[1], None, votes
        return RecognitionStatus.AMBIGUOUS, None, REASON_IDENTITY_UNSTABLE, votes
    if votes.get("~unknown", 0) >= need:
        return RecognitionStatus.UNKNOWN, None, REASON_UNKNOWN_FACE, votes
    return RecognitionStatus.AMBIGUOUS, None, REASON_IDENTITY_UNSTABLE, votes


def evaluate_burst(frames: Sequence[BurstFrame], settings: Optional[Settings] = None,
                   model_available: bool = True, still_spread: Optional[float] = None) -> BurstVerdict:
    """One liveness + identity verdict for a burst (see module docstring).

    ``still_spread``: largest fixed-position face-thumbnail difference across the burst (see
    ``scan`` in face_worker.py); ``None`` skips the still-image check.
    """
    s = settings or get_settings()
    min_frames = max(1, int(s.LIVENESS_BURST_MIN_FRAMES))
    face_frames = [f for f in frames if f.has_face]
    usable = [f for f in face_frames if f.usable]
    frozen = [f for f in face_frames if f.frozen]
    noise = float(getattr(s, "LIVENESS_LANDMARK_NOISE_PX", 0.5) or 0.5)
    stats: dict[str, Any] = {
        "frames": len(frames),
        "frames_with_face": len(face_frames),
        "usable_frames": len(usable),
        "frozen_frames": len(frozen),
        "multi_face_frames": sum(1 for f in frames if f.faces_detected > 1),
        "min_frame_mad": _round(min((f.min_mad for f in face_frames if f.min_mad is not None), default=None)),
        "span_s": _round(frames[-1].timestamp - frames[0].timestamp) if len(frames) > 1 else 0.0,
        "pad_median": None, "pad_min": None, "pad_max": None,
        "live_ratio": None, "spoof_ratio": None, "motion_score": None,
        "live_threshold_applied": None,
        "still_spread": _round(still_spread), "replay_matches": None,
    }
    id_status, person_id, id_retry, votes = _identity(face_frames, s)
    stats["identity_votes"] = votes
    model_id = next((f.model_id for f in reversed(usable) if f.model_id), None)
    qualities = [f.quality for f in usable if f.quality is not None]
    face_quality = float(statistics.median(qualities)) if qualities else None

    def result(status: LivenessStatus, reasons: list[str], retry: Optional[str],
               confidence: Optional[float] = None, spoof: Optional[float] = None) -> BurstVerdict:
        lr = LivenessResult(
            liveness_status=status, liveness_confidence=confidence, spoof_probability=spoof,
            attack_type=None, verification_mode=VerificationMode.PASSIVE_TEMPORAL,
            challenge_status=ChallengeStatus.UNAVAILABLE, face_quality=face_quality,
            requires_reverification=False, reasons=reasons, model_id=model_id,
            frames_evaluated=len(usable))
        return BurstVerdict(lr, id_status, person_id, retry, stats)

    if not face_frames:
        return result(LivenessStatus.INSUFFICIENT_QUALITY, [REASON_NO_FACE], REASON_NO_FACE)
    if not model_available or all(f.live is None for f in face_frames):
        return result(LivenessStatus.UNCERTAIN, [REASON_MODEL_UNAVAILABLE], REASON_MODEL_UNAVAILABLE)
    if float(stats["span_s"] or 0.0) > float(s.LIVENESS_BURST_MAX_SPAN_S):
        return result(LivenessStatus.UNCERTAIN, [REASON_SPAN_EXCEEDED], REASON_SPAN_EXCEEDED)

    # One face track: the primary face may not jump between frames (someone else stepping in).
    for prev, cur in zip(face_frames, face_frames[1:]):
        if _iou(prev.bbox, cur.bbox) < BURST_TRACK_IOU:
            return result(LivenessStatus.UNCERTAIN, [REASON_TRACK_BROKEN], REASON_TRACK_BROKEN)

    if len(usable) < min_frames:
        distinct = len(face_frames) - len(frozen)
        if frozen and distinct < min_frames:
            return result(LivenessStatus.UNCERTAIN, [REASON_FROZEN_FEED], REASON_FROZEN_FEED)
        if len(face_frames) >= min_frames:
            reasons = [REASON_INSUFFICIENT_USABLE_FRAMES]
            for f in face_frames:
                reasons.extend(r for r in f.unusable if r not in reasons)
            return result(LivenessStatus.INSUFFICIENT_QUALITY, reasons, REASON_INSUFFICIENT_USABLE_FRAMES)
        return result(LivenessStatus.VERIFICATION_REQUIRED, [REASON_INSUFFICIENT_FRAMES], REASON_INSUFFICIENT_FRAMES)

    still_bar = float(getattr(s, "LIVENESS_BURST_STILL_SPREAD", 0.0) or 0.0)
    if still_bar > 0 and still_spread is not None and still_spread < still_bar:
        # One still image (re-encoded / brightness-shifted / noise added) or a frozen camera.
        return result(LivenessStatus.UNCERTAIN, [REASON_STATIC_IMAGE], REASON_STATIC_IMAGE)

    lives = [float(f.live) for f in usable]
    spoofs = [float(f.spoof) for f in usable if f.spoof is not None]
    median_live = float(statistics.median(lives))
    median_spoof = float(statistics.median(spoofs)) if spoofs else None
    spoof_ratio = sum(1 for v in lives if v <= s.LIVENESS_SPOOF_THRESHOLD) / len(lives)
    motion = motion_score(usable, noise)
    has_motion = motion is not None and motion > 1.0
    live_bar = float(s.LIVENESS_BURST_LIVE_THRESHOLD)
    if has_motion:
        live_bar = max(float(s.LIVENESS_SPOOF_THRESHOLD) + 0.05, live_bar - float(s.LIVENESS_BURST_MOTION_RELAX))
    live_ratio = sum(1 for v in lives if v >= live_bar) / len(lives)
    stats.update(pad_median=_round(median_live), pad_min=_round(min(lives)), pad_max=_round(max(lives)),
                 live_ratio=_round(live_ratio), spoof_ratio=_round(spoof_ratio), motion_score=_round(motion),
                 live_threshold_applied=_round(live_bar))

    max_spoof_ratio = float(s.LIVENESS_BURST_MAX_SPOOF_RATIO)
    if spoof_ratio > max_spoof_ratio and median_live <= s.LIVENESS_SPOOF_THRESHOLD:
        return result(LivenessStatus.SPOOF, [REASON_SPOOF_MAJORITY], None, spoof=median_spoof)

    if (median_live >= live_bar and live_ratio >= float(s.LIVENESS_BURST_MIN_LIVE_RATIO)
            and spoof_ratio <= max_spoof_ratio):
        reasons = [REASON_PAD_CONSISTENT] + ([REASON_NON_RIGID_MOTION] if has_motion else [])
        return result(LivenessStatus.LIVE, reasons, id_retry, confidence=median_live, spoof=median_spoof)

    reasons = []
    if spoof_ratio > max_spoof_ratio:
        reasons.append(REASON_SPOOF_MAJORITY)
    if median_live >= live_bar:
        reasons.append(REASON_PAD_INCONSISTENT)
    elif median_live > s.LIVENESS_SPOOF_THRESHOLD:
        reasons.append(REASON_SCORE_BETWEEN)
    return result(LivenessStatus.UNCERTAIN, reasons or [REASON_SCORE_BETWEEN], reasons[0] if reasons else REASON_SCORE_BETWEEN,
                  spoof=median_spoof)


def _round(v: Optional[float], nd: int = 4) -> Optional[float]:
    return None if v is None else round(float(v), nd)
