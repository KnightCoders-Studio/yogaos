"""MiniFASNet passive presentation-attack-detection adapter (ARCHITECTURE §3.4).

Provenance: Silent-Face-Anti-Spoofing, Minivision (https://github.com/minivision-ai/Silent-Face-Anti-Spoofing),
Apache-2.0. Weights ``2.7_80x80_MiniFASNetV2.pth`` and ``4_0_0_80x80_MiniFASNetV1SE.pth`` converted
to ONNX by ``scripts/convert_minifasnet.py``.

Model I/O (both members of the ensemble):
    input  ``input``  float32 [N, 3, 80, 80], BGR channel order, raw 0-255 (no normalisation)
    output ``logits`` float32 [N, 3]; after softmax class 1 = bona fide, classes 0 / 2 = attack

Each member sees a different context crop around the face (bbox scaled by 2.7 resp. 4.0 about
its centre, shifted to stay inside the frame — upstream ``CropImage`` semantics). The fused live
score is the mean of the members' class-1 probabilities. It is a model score, not a calibrated
probability; thresholds must be calibrated per deployment.
"""

from __future__ import annotations

import hashlib
import logging
import os
import threading
import time
from dataclasses import dataclass
from typing import Any, Optional, Sequence

import cv2
import numpy as np

from recognition.settings import Settings, get_settings
from recognition.interfaces import FaceDetection, ModelMetadata, ModelNotAvailableError, PassiveLivenessScore

logger = logging.getLogger(__name__)

MODEL_ID = "minifasnet-ensemble"
MODEL_VERSION = "1.0.0"
INPUT_SIZE = 80
LIVE_CLASS_INDEX = 1

#: Pinned checksums (same values as the full engine's registry entry ``minifasnet-ensemble``).
_FALLBACK_SHA256: dict[str, str] = {
    "minifasnet_minifasnetv2_s2.7.onnx": "ee4801ce1f8a254b26fd1e95f494502eedfb488d46be063f529960f9284dd980",
    "minifasnet_minifasnetv1se_s4.onnx": "0ce6935b533322bca1e0b69de3254b25647532b8d1a4195bf3b9af3ef5a51ea2",
}


@dataclass(frozen=True)
class _MemberSpec:
    """One ensemble member: ONNX file and the context scale of its input crop."""

    name: str
    filename: str
    scale: float


MEMBERS: tuple[_MemberSpec, ...] = (
    _MemberSpec("minifasnetv2_2.7", "minifasnet_minifasnetv2_s2.7.onnx", 2.7),
    _MemberSpec("minifasnetv1se_4.0", "minifasnet_minifasnetv1se_s4.onnx", 4.0),
)


def _expected_checksums() -> dict[str, str]:
    """Pinned SHA-256 of each ensemble member (this embedded engine has no model registry)."""
    return dict(_FALLBACK_SHA256)


def _providers(settings: Settings) -> list[str]:
    """ORT execution providers for ``INFERENCE_DEVICE`` (auto|cpu|cuda); CPU is always last."""
    device = str(getattr(settings, "INFERENCE_DEVICE", "auto") or "auto").lower()
    if device == "cpu":
        return ["CPUExecutionProvider"]
    try:
        import onnxruntime as ort

        available = set(ort.get_available_providers())
    except Exception:  # pragma: no cover - onnxruntime missing is reported by load_model
        return ["CPUExecutionProvider"]
    if "CUDAExecutionProvider" in available:
        return ["CUDAExecutionProvider", "CPUExecutionProvider"]
    if device == "cuda":
        logger.warning("INFERENCE_DEVICE=cuda but CUDAExecutionProvider is unavailable; using CPU")
    return ["CPUExecutionProvider"]


def _session_options(ort: Any, settings: Settings) -> Any:
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = max(1, int(settings.INFERENCE_INTRA_OP_THREADS))
    opts.inter_op_num_threads = 1
    opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    return opts


def sha256_file(path: str) -> str:
    """Hex SHA-256 of a file, streamed in 1 MiB chunks."""
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def get_new_box(src_w: int, src_h: int, bbox: Sequence[float], scale: float) -> tuple[int, int, int, int]:
    """Context box around a face, faithful port of upstream ``CropImage._get_new_box``.

    The scale is first capped so the box fits the frame, the box is scaled about the bbox centre,
    then shifted (not shrunk) back inside ``[0, src_w-1] x [0, src_h-1]``.

    Args:
        src_w: Frame width.
        src_h: Frame height.
        bbox: ``(x, y, w, h)`` face box.
        scale: Context scale factor (2.7 / 4.0 for the shipped models).

    Returns:
        ``(left, top, right, bottom)`` inclusive pixel coordinates.
    """
    x, y, box_w, box_h = (float(v) for v in bbox)
    scale = min((src_h - 1) / box_h, min((src_w - 1) / box_w, scale))
    new_width = box_w * scale
    new_height = box_h * scale
    center_x, center_y = box_w / 2 + x, box_h / 2 + y

    left_top_x = center_x - new_width / 2
    left_top_y = center_y - new_height / 2
    right_bottom_x = center_x + new_width / 2
    right_bottom_y = center_y + new_height / 2

    if left_top_x < 0:
        right_bottom_x -= left_top_x
        left_top_x = 0
    if left_top_y < 0:
        right_bottom_y -= left_top_y
        left_top_y = 0
    if right_bottom_x > src_w - 1:
        left_top_x -= right_bottom_x - src_w + 1
        right_bottom_x = src_w - 1
    if right_bottom_y > src_h - 1:
        left_top_y -= right_bottom_y - src_h + 1
        right_bottom_y = src_h - 1

    return int(left_top_x), int(left_top_y), int(right_bottom_x), int(right_bottom_y)


def crop_face(frame: np.ndarray, bbox: Sequence[float], scale: float, out_size: int = INPUT_SIZE) -> np.ndarray:
    """Upstream ``CropImage.crop``: slice the context box (inclusive) and resize to ``out_size``²."""
    src_h, src_w = frame.shape[:2]
    left, top, right, bottom = get_new_box(src_w, src_h, bbox, scale)
    patch = frame[top: bottom + 1, left: right + 1]
    return cv2.resize(patch, (out_size, out_size))


def _softmax(logits: np.ndarray) -> np.ndarray:
    shifted = logits - logits.max(axis=1, keepdims=True)
    exp = np.exp(shifted)
    return exp / exp.sum(axis=1, keepdims=True)


def _to_bgr(frame: np.ndarray) -> np.ndarray:
    if frame.ndim == 2:
        return cv2.cvtColor(frame, cv2.COLOR_GRAY2BGR)
    if frame.ndim == 3 and frame.shape[2] == 4:
        return cv2.cvtColor(frame, cv2.COLOR_BGRA2BGR)
    if frame.ndim == 3 and frame.shape[2] == 3:
        return frame
    raise ValueError(f"Unsupported frame shape {frame.shape}")


class MiniFASNetAdapter:
    """``LivenessAdapter`` backed by the two-member MiniFASNet ONNX ensemble.

    Thread-safe after :meth:`load_model`: ORT ``InferenceSession.run`` may be called concurrently.

    Args:
        models_dir: Directory containing the ONNX files (default ``settings.MODELS_DIR``).
        settings: Settings override (default :func:`get_settings`).
    """

    model_id: str = MODEL_ID

    def __init__(self, models_dir: Optional[str] = None, settings: Optional[Settings] = None) -> None:
        self.settings = settings or get_settings()
        self.models_dir = models_dir or self.settings.MODELS_DIR
        self.model_version = MODEL_VERSION
        self._sessions: dict[str, Any] = {}
        self._input_names: dict[str, str] = {}
        self._providers: list[str] = []
        self._lock = threading.Lock()

    # ── lifecycle ───────────────────────────────────────────────────────────

    def load_model(self) -> None:
        """Verify checksums and create one ORT session per ensemble member.

        Raises:
            ModelNotAvailableError: onnxruntime missing, a file missing, checksum mismatch, or
                the session could not be created. No partial ensemble is ever left loaded.
        """
        with self._lock:
            if self._sessions:
                return
            try:
                import onnxruntime as ort
            except ImportError as exc:
                raise ModelNotAvailableError("onnxruntime is not installed") from exc

            expected = _expected_checksums()
            providers = _providers(self.settings)
            sessions: dict[str, Any] = {}
            input_names: dict[str, str] = {}
            for member in MEMBERS:
                path = os.path.join(self.models_dir, member.filename)
                if not os.path.isfile(path):
                    raise ModelNotAvailableError(f"MiniFASNet model file not found: {path}")
                want = expected.get(member.filename)
                if not want:
                    raise ModelNotAvailableError(f"No registered checksum for {member.filename}")
                got = sha256_file(path)
                if got != want:
                    raise ModelNotAvailableError(
                        f"Checksum mismatch for {member.filename}: expected {want}, got {got}"
                    )
                try:
                    sess = ort.InferenceSession(
                        path, sess_options=_session_options(ort, self.settings), providers=providers
                    )
                except Exception as exc:
                    raise ModelNotAvailableError(f"Failed to load {member.filename}: {exc}") from exc
                sessions[member.name] = sess
                input_names[member.name] = sess.get_inputs()[0].name
            self._sessions = sessions
            self._input_names = input_names
            self._providers = providers
            logger.info("Loaded MiniFASNet ensemble from %s (providers=%s)", self.models_dir, providers)

    def is_loaded(self) -> bool:
        """True when every ensemble member has a live ORT session."""
        return len(self._sessions) == len(MEMBERS)

    @property
    def providers(self) -> list[str]:
        """Execution providers the sessions were created with (empty until loaded)."""
        return list(self._providers)

    def get_model_metadata(self) -> ModelMetadata:
        """Provenance and licence of the ensemble."""
        return ModelMetadata(
            model_id=MODEL_ID,
            version=MODEL_VERSION,
            embedding_dim=0,
            license="Apache-2.0",
            license_url="https://github.com/minivision-ai/Silent-Face-Anti-Spoofing/blob/master/LICENSE",
            commercial_use=True,
            input_size=(INPUT_SIZE, INPUT_SIZE),
            description=(
                "Silent-Face-Anti-Spoofing MiniFASNetV2 (scale 2.7) + MiniFASNetV1SE (scale 4.0) "
                "passive PAD ensemble; fused score = mean bona-fide softmax (uncalibrated)."
            ),
        )

    # ── inference ───────────────────────────────────────────────────────────

    def score(self, frame: np.ndarray, detection: FaceDetection) -> PassiveLivenessScore:
        """Score one face in a full BGR frame.

        Raises:
            ModelNotAvailableError: The ensemble is not loaded.
            ValueError: Unsupported frame or empty/invalid bbox.
        """
        return self.score_batch(frame, [detection])[0]

    def score_batch(self, frame: np.ndarray, detections: Sequence[FaceDetection]) -> list[PassiveLivenessScore]:
        """Score all faces of one frame with one ORT run per ensemble member.

        ``latency_ms`` on each result is the wall time of the whole batch (crop + inference).

        Raises:
            ModelNotAvailableError: The ensemble is not loaded.
            ValueError: Unsupported frame or empty/invalid bbox.
        """
        if not self.is_loaded():
            raise ModelNotAvailableError("MiniFASNet ensemble is not loaded")
        if not detections:
            return []
        started = time.perf_counter()
        bgr = _to_bgr(frame)
        for det in detections:
            _, _, w, h = det.bbox
            if w <= 0 or h <= 0:
                raise ValueError(f"Invalid face bbox {det.bbox}")

        probs_by_member: dict[str, np.ndarray] = {}
        for member in MEMBERS:
            batch = np.stack(
                [crop_face(bgr, det.bbox, member.scale).transpose(2, 0, 1) for det in detections]
            ).astype(np.float32)
            logits = self._sessions[member.name].run(None, {self._input_names[member.name]: batch})[0]
            probs_by_member[member.name] = _softmax(np.asarray(logits, dtype=np.float64))

        latency_ms = (time.perf_counter() - started) * 1000.0
        results: list[PassiveLivenessScore] = []
        for i in range(len(detections)):
            per_model = {name: [float(p) for p in probs[i]] for name, probs in probs_by_member.items()}
            live = float(np.mean([probs[i, LIVE_CLASS_INDEX] for probs in probs_by_member.values()]))
            results.append(
                PassiveLivenessScore(
                    live_probability=live,
                    spoof_probability=1.0 - live,
                    per_model=per_model,
                    attack_type=None,  # classes 0/2 are not documented attack instruments
                    model_id=MODEL_ID,
                    model_version=MODEL_VERSION,
                    latency_ms=latency_ms,
                )
            )
        return results
