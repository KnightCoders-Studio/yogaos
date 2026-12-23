"""Recognition interfaces and data contracts.

Each AI capability is an independent *adapter* behind a Protocol so models can be swapped
without touching orchestration code:

    FaceRecognitionAdapter  detect + align + embed (AdaFace)
    LivenessAdapter         (frame, detection) -> PassiveLivenessScore   (presentation attack detection)
    EyeStateAdapter         (frame, detection) -> eye openness           (optional; enables blink challenges)

Liveness contracts are ported from the full Face Detection API engine.
"""

from dataclasses import dataclass, field
from typing import Optional, Protocol, runtime_checkable

import numpy as np


@dataclass
class FaceDetection:
    """Detected face bounding box and keypoints (pixel coordinates of the ORIGINAL image)."""
    bbox: tuple[int, int, int, int]  # x, y, w, h
    landmarks: np.ndarray            # shape (5, 2): right-eye(viewer-left), left-eye, nose, mouth-R, mouth-L
    confidence: float
    face_index: int
    landmarks_estimated: bool = False  # True when landmarks were NOT produced by a landmark model


@dataclass
class FaceEmbedding:
    """Normalized feature representation of a detected face."""
    vector: np.ndarray               # normalized L2 embedding
    model_id: str
    model_version: str
    embedding_dim: int
    quality_score: float


@dataclass
class ModelMetadata:
    """Model provenance and licensing metadata."""
    model_id: str
    version: str
    embedding_dim: int
    license: str
    license_url: str
    commercial_use: bool
    input_size: tuple[int, int]
    description: str

    @property
    def model_version(self) -> str:  # alias used by some call sites
        return self.version


@dataclass
class PassiveLivenessScore:
    """Raw output of a presentation-attack-detection model for ONE face in ONE frame.

    ``live_probability`` is the model's softmax output for the bona-fide class (fused across
    ensemble members). It is a model score, NOT a calibrated probability of liveness.
    """
    live_probability: float
    spoof_probability: float
    per_model: dict[str, list[float]] = field(default_factory=dict)  # model_id -> class probs
    attack_type: Optional[str] = None   # only set if the model itself distinguishes attack classes
    model_id: str = ""
    model_version: str = ""
    latency_ms: float = 0.0


class ModelNotAvailableError(RuntimeError):
    """Raised when an ONNX model file is missing or cannot be loaded."""
    pass


class LicenseBlockerError(RuntimeError):
    """Raised when an adapter cannot be loaded due to licensing restrictions."""
    pass


@runtime_checkable
class LivenessAdapter(Protocol):
    model_id: str

    def load_model(self) -> None: ...

    def is_loaded(self) -> bool: ...

    def score(self, frame: np.ndarray, detection: FaceDetection) -> PassiveLivenessScore:
        """Score one face. ``frame`` is the full BGR frame (PAD models use context around the face)."""
        ...

    def get_model_metadata(self) -> ModelMetadata: ...


@runtime_checkable
class EyeStateAdapter(Protocol):
    model_id: str

    def is_loaded(self) -> bool: ...

    def eye_openness(self, frame: np.ndarray, detection: FaceDetection) -> Optional[tuple[float, float]]:
        """Return (left, right) eye-aspect-ratio-like openness, or None if not measurable."""
        ...


@runtime_checkable
class FaceRecognitionAdapter(Protocol):
    """Protocol for pluggable face recognition adapters."""

    def load_model(self) -> None:
        """Load model weights and initialize inference session."""
        ...

    def is_loaded(self) -> bool:
        """Return True if model is loaded and ready for inference."""
        ...

    def detect_faces(self, image: np.ndarray) -> list[FaceDetection]:
        """Detect all faces in an image."""
        ...

    def align_face(self, image: np.ndarray, landmarks: np.ndarray) -> np.ndarray:
        """Align face image using 5 landmarks to canonical template."""
        ...

    def generate_embedding(self, aligned_face: np.ndarray) -> FaceEmbedding:
        """Generate normalized feature vector from aligned face."""
        ...

    def get_model_metadata(self) -> ModelMetadata:
        """Return metadata including license information."""
        ...
