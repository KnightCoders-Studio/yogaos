"""Operating points of the face engine. They are uncalibrated defaults: tune them on the studio's own camera."""
import os
from dataclasses import dataclass
from functools import lru_cache


@dataclass(frozen=True)
class Settings:
    MODELS_DIR: str = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "models")
    FACE_MATCH_THRESHOLD_ADAFACE: float = 0.46
    DETECTOR_MIN_CONFIDENCE: float = 0.60
    MIN_FACE_SIZE_PX: int = 40
    INFERENCE_DEVICE: str = "cpu"
    INFERENCE_INTRA_OP_THREADS: int = 2
    LIVENESS_LIVE_THRESHOLD: float = 0.85
    LIVENESS_SPOOF_THRESHOLD: float = 0.35
    LIVENESS_MIN_FACE_PX: int = 80
    LIVENESS_TEMPORAL_MIN_FRAMES: int = 5
    LIVENESS_TEMPORAL_WINDOW: int = 30
    LIVENESS_TEMPORAL_MAX_SPOOF_RATIO: float = 0.2
    LIVENESS_LANDMARK_NOISE_PX: float = 0.5
    LIVENESS_BURST_MIN_FRAMES: int = 4
    LIVENESS_BURST_LIVE_THRESHOLD: float = 0.85
    LIVENESS_BURST_MIN_LIVE_RATIO: float = 0.6
    LIVENESS_BURST_MAX_SPOOF_RATIO: float = 0.25
    LIVENESS_BURST_MOTION_RELAX: float = 0.05
    LIVENESS_BURST_FROZEN_MAD: float = 0.35
    LIVENESS_BURST_STILL_SPREAD: float = 0.6
    LIVENESS_BURST_MIN_IDENTITY_RATIO: float = 0.75
    LIVENESS_BURST_MAX_SPAN_S: float = 5.0


@lru_cache()
def get_settings() -> Settings:
    return Settings()
