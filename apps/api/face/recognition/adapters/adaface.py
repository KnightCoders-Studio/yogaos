"""AdaFace IR-50 Face Recognition Adapter.

Citations and Provenance:
- Repository: https://github.com/mk-minchul/AdaFace
- License: MIT License
- Checkpoint source: https://github.com/yakhyo/adaface-onnx
- Training data note: WebFace12M (research terms apply to data — review before commercial deployment).
"""

import os
import logging
from typing import List, Optional
import numpy as np
import cv2

from recognition.interfaces import (
    FaceDetection,
    FaceEmbedding,
    ModelMetadata,
    ModelNotAvailableError,
)
from recognition.detector import FaceDetector
from recognition.alignment import align_face_112
from recognition.quality import assess_quality
from recognition.settings import get_settings

logger = logging.getLogger(__name__)

try:
    import onnxruntime as ort
    _ORT_AVAILABLE = True
except ImportError:
    ort = None  # type: ignore
    _ORT_AVAILABLE = False


class AdaFaceAdapter:
    """AdaFace IR-50 ONNX Face Recognition Adapter."""

    def __init__(
        self,
        model_path: Optional[str] = None,
        detector: Optional[FaceDetector] = None
    ) -> None:
        settings = get_settings()
        self.model_id = "adaface-ir50"
        self.model_version = "1.0.0"
        self.embedding_dim = 512
        self.license = "MIT"
        self.commercial_use = True
        self.input_size = (112, 112)

        if model_path:
            self.model_path = model_path
        else:
            # Check candidate model paths
            candidates = [
                os.path.join(settings.MODELS_DIR, "adaface_ir_50.onnx"),
                os.path.join(settings.MODELS_DIR, "adaface_ir50_webface12m.onnx"),
                os.path.join(settings.MODELS_DIR, "adaface_ir50_webface4m.onnx"),
            ]
            found = None
            for cand in candidates:
                if os.path.isfile(cand):
                    found = cand
                    break
            self.model_path = found or candidates[0]

        self._detector = detector or FaceDetector()
        self._session: Optional[object] = None
        self._input_name: Optional[str] = None
        self._output_name: Optional[str] = None

    def load_model(self) -> None:
        """
        Load the AdaFace ONNX runtime session.

        Raises:
            ModelNotAvailableError: If model file does not exist or ONNX runtime is unavailable.
        """
        if not _ORT_AVAILABLE or ort is None:
            raise ModelNotAvailableError(
                "onnxruntime is not installed or available. Please install onnxruntime."
            )

        if not os.path.isfile(self.model_path):
            raise ModelNotAvailableError(
                f"AdaFace IR-50 ONNX model checkpoint not found at '{self.model_path}'. "
                f"Please download the ONNX model from https://github.com/yakhyo/adaface-onnx "
                f"and place it at '{self.model_path}'. "
                f"Automatic download without user confirmation is disabled by policy."
            )

        try:
            # Set up ONNX runtime inference session with CPU provider by default
            opts = ort.SessionOptions()
            opts.intra_op_num_threads = 2
            opts.inter_op_num_threads = 1
            opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL

            providers = ["CPUExecutionProvider"]
            self._session = ort.InferenceSession(self.model_path, sess_options=opts, providers=providers)
            inputs = self._session.get_inputs()
            outputs = self._session.get_outputs()
            self._input_name = inputs[0].name
            self._output_name = outputs[0].name
            logger.info(f"Loaded AdaFace ONNX model from {self.model_path}")
        except Exception as e:
            raise ModelNotAvailableError(f"Failed to load AdaFace ONNX model at '{self.model_path}': {e}") from e

    def is_loaded(self) -> bool:
        """Check if ONNX session is loaded and ready for inference."""
        return self._session is not None

    def detect_faces(self, image: np.ndarray) -> List[FaceDetection]:
        """Detect faces using detector."""
        return self._detector.detect(image)

    def align_face(self, image: np.ndarray, landmarks: np.ndarray) -> np.ndarray:
        """Align face using 5-point landmarks to 112x112 canonical template."""
        return align_face_112(image, landmarks)

    def generate_embedding(self, aligned_face: np.ndarray) -> FaceEmbedding:
        """
        Preprocess 112x112 face, run inference, and return L2-normalized embedding.

        Args:
            aligned_face: 112x112 uint8 image (BGR)

        Returns:
            FaceEmbedding with 512-dim L2-normalized vector.
        """
        if not self.is_loaded():
            raise RuntimeError(
                f"Model '{self.model_id}' is not loaded. Call load_model() first."
            )

        if aligned_face is None or aligned_face.shape[:2] != (112, 112):
            raise ValueError(f"Expected aligned face of shape (112, 112, 3), got {getattr(aligned_face, 'shape', None)}")

        # Assess quality score
        _, quality_score = assess_quality(aligned_face)

        # Preprocess: BGR -> RGB, scale to [-1.0, 1.0], shape (1, 3, 112, 112)
        if len(aligned_face.shape) == 3:
            rgb_face = cv2.cvtColor(aligned_face, cv2.COLOR_BGR2RGB)
        else:
            rgb_face = cv2.cvtColor(aligned_face, cv2.COLOR_GRAY2RGB)

        # Normalize with mean=0.5, std=0.5: (pixel / 255.0 - 0.5) / 0.5 = (pixel - 127.5) / 127.5
        normalized = (rgb_face.astype(np.float32) - 127.5) / 127.5
        # HWC -> CHW -> NCHW
        input_tensor = np.transpose(normalized, (2, 0, 1))
        input_tensor = np.expand_dims(input_tensor, axis=0).astype(np.float32)

        # Run ONNX inference
        outputs = self._session.run([self._output_name], {self._input_name: input_tensor})
        raw_vec = outputs[0].flatten().astype(np.float32)

        # L2-normalization
        norm = np.linalg.norm(raw_vec)
        if norm > 0:
            normalized_vec = raw_vec / norm
        else:
            normalized_vec = raw_vec

        return FaceEmbedding(
            vector=normalized_vec,
            model_id=self.model_id,
            model_version=self.model_version,
            embedding_dim=self.embedding_dim,
            quality_score=quality_score
        )

    def get_model_metadata(self) -> ModelMetadata:
        """Return model metadata and licensing information."""
        return ModelMetadata(
            model_id=self.model_id,
            version=self.model_version,
            embedding_dim=self.embedding_dim,
            license=self.license,
            license_url="https://github.com/mk-minchul/AdaFace/blob/master/LICENSE",
            commercial_use=self.commercial_use,
            input_size=self.input_size,
            description="AdaFace IR-50 feature extractor trained on WebFace12M (MIT License)."
        )
