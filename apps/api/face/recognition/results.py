"""Result vocabulary for the three independent questions the engine answers.

    1. WHO is the person?                      -> IdentityResult      (recognition engine)
    2. IS the person physically present?        -> LivenessResult      (liveness engines)
    3. Do both satisfy the configured policy?   -> VerificationOutcome (policy engine)

These are NEVER collapsed into a single field. ``RecognitionStatus.MATCHED`` says nothing about
liveness; ``LivenessStatus.LIVE`` says nothing about identity.
"""

from dataclasses import asdict, dataclass, field
from enum import Enum
from typing import Any, Optional


class InputType(str, Enum):
    IMAGE = "IMAGE"                  # uploaded still(s) — can NEVER be live-verified
    WEBCAM = "WEBCAM"                # interactive browser/USB webcam session
    LIVE_CAMERA = "LIVE_CAMERA"      # unattended live stream (RTSP/IP/CCTV/server-side USB)


class RecognitionStatus(str, Enum):
    MATCHED = "MATCHED"
    AMBIGUOUS = "AMBIGUOUS"          # near threshold or two candidates too close
    UNKNOWN = "UNKNOWN"              # no gallery entry within threshold
    NO_FACE = "NO_FACE"
    INSUFFICIENT_QUALITY = "INSUFFICIENT_QUALITY"


class LivenessStatus(str, Enum):
    LIVE = "LIVE"
    SPOOF = "SPOOF"
    UNCERTAIN = "UNCERTAIN"
    INSUFFICIENT_QUALITY = "INSUFFICIENT_QUALITY"
    VERIFICATION_REQUIRED = "VERIFICATION_REQUIRED"  # more evidence needed (e.g. active challenge)
    NOT_VERIFIED = "NOT_VERIFIED"                    # liveness not applicable/not attempted (images)


class VerificationMode(str, Enum):
    NONE = "NONE"
    PASSIVE = "PASSIVE"
    PASSIVE_TEMPORAL = "PASSIVE_TEMPORAL"
    ACTIVE = "ACTIVE"
    ACTIVE_AND_PASSIVE = "ACTIVE_AND_PASSIVE"


class ChallengeStatus(str, Enum):
    NOT_REQUIRED = "NOT_REQUIRED"
    PENDING = "PENDING"
    IN_PROGRESS = "IN_PROGRESS"
    PASSED = "PASSED"
    FAILED = "FAILED"
    EXPIRED = "EXPIRED"
    UNAVAILABLE = "UNAVAILABLE"      # cannot be issued for this source (e.g. CCTV)


class VerificationStatus(str, Enum):
    INTERACTIVE_LIVE_VERIFIED = "INTERACTIVE_LIVE_VERIFIED"    # identity + active + passive liveness
    PASSIVE_LIVENESS_SUPPORTED = "PASSIVE_LIVENESS_SUPPORTED"  # identity + passive (temporal) liveness
    IDENTITY_MATCH_ONLY = "IDENTITY_MATCH_ONLY"                # identity matched, liveness not established
    SPOOF_SUSPECTED = "SPOOF_SUSPECTED"
    UNCERTAIN = "UNCERTAIN"
    UNVERIFIED = "UNVERIFIED"                                  # no identity match


class AttackType(str, Enum):
    PRINT = "PRINT"
    SCREEN_REPLAY = "SCREEN_REPLAY"  # phone / tablet / laptop / monitor display or replayed video
    MASK = "MASK"
    UNKNOWN = "UNKNOWN"


@dataclass
class IdentityCandidate:
    person_id: str
    external_id: Optional[str]
    full_name: str
    department: Optional[str]
    distance: float          # cosine distance, lower = more similar
    similarity: float        # 1 - distance, clamped to [0,1]; NOT a probability


@dataclass
class IdentityResult:
    status: RecognitionStatus
    best: Optional[IdentityCandidate] = None
    candidates: list[IdentityCandidate] = field(default_factory=list)
    threshold: Optional[float] = None
    model_id: Optional[str] = None
    model_version: Optional[str] = None
    top2_gap: Optional[float] = None


@dataclass
class LivenessResult:
    liveness_status: LivenessStatus
    liveness_confidence: Optional[float]     # model live score for LIVE verdicts, else None
    spoof_probability: Optional[float]       # model spoof score when computed, else None
    attack_type: Optional[str]
    verification_mode: VerificationMode
    challenge_status: ChallengeStatus
    face_quality: Optional[float]
    requires_reverification: bool
    reasons: list[str] = field(default_factory=list)  # machine-readable reason codes
    model_id: Optional[str] = None
    frames_evaluated: int = 0

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        for k in ("liveness_status", "verification_mode", "challenge_status"):
            d[k] = getattr(self, k).value
        return d

    @classmethod
    def not_verified(cls, reason: str = "image_input", face_quality: Optional[float] = None) -> "LivenessResult":
        return cls(LivenessStatus.NOT_VERIFIED, None, None, None, VerificationMode.NONE,
                   ChallengeStatus.NOT_REQUIRED, face_quality, False, [reason])


@dataclass
class VerificationOutcome:
    input_type: InputType
    verification_status: VerificationStatus
    attendance_eligible: bool
    policy_id: str
    reasons: list[str] = field(default_factory=list)
