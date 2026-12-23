"""Face detector implementation using OpenCV YuNet Deep Learning with MediaPipe & Haar fallbacks."""

import os
import logging
from typing import List, Optional
import numpy as np
import cv2

from recognition.interfaces import FaceDetection
from recognition.settings import get_settings

logger = logging.getLogger(__name__)

# Try to import MediaPipe
try:
    import mediapipe as mp
    _MEDIAPIPE_AVAILABLE = True
except ImportError:
    mp = None  # type: ignore
    _MEDIAPIPE_AVAILABLE = False


class FaceDetector:
    """Detects human faces in images and extracts 5-point facial landmarks."""

    def __init__(
        self,
        min_confidence: float = 0.55,
        min_face_size: int = 24,
        model_selection: int = 1
    ):
        self.min_confidence = min_confidence
        self.min_face_size = min_face_size
        self.model_selection = model_selection
        settings = get_settings()

        # Check for YuNet deep-learning face detection model
        self.yunet_model_path: Optional[str] = None
        candidates = [
            os.path.join(settings.MODELS_DIR, "face_detection_yunet_2023mar.onnx"),
            os.path.join(os.path.dirname(__file__), "../models/face_detection_yunet_2023mar.onnx"),
            "models/face_detection_yunet_2023mar.onnx",
        ]
        for p in candidates:
            if os.path.isfile(p):
                self.yunet_model_path = os.path.abspath(p)
                break

        self._has_yunet = hasattr(cv2, "FaceDetectorYN") and self.yunet_model_path is not None

        # MediaPipe detector initialization
        self._mp_detector = None
        if _MEDIAPIPE_AVAILABLE and mp is not None and hasattr(mp, "solutions") and hasattr(mp.solutions, "face_detection"):
            try:
                self._mp_detector = mp.solutions.face_detection.FaceDetection(
                    min_detection_confidence=self.min_confidence,
                    model_selection=self.model_selection
                )
            except Exception as e:
                logger.debug(f"MediaPipe FaceDetection initialization skipped: {e}")
                self._mp_detector = None

    def detect(self, image: np.ndarray) -> List[FaceDetection]:
        """
        Detect faces and extract 5 canonical landmarks.

        Args:
            image: BGR or RGB image as numpy ndarray (H, W, C)

        Returns:
            List of FaceDetection objects sorted by area (largest first).
        """
        if image is None or image.size == 0:
            return []

        h, w = image.shape[:2]
        if h < self.min_face_size or w < self.min_face_size:
            return []

        detections: List[FaceDetection] = []

        # 1. Primary: OpenCV YuNet Deep Learning (Apache-2.0, precise, zero leaf/texture false-positives)
        if self._has_yunet and self.yunet_model_path:
            detections = self._detect_yunet(image, h, w)
        # 2. Secondary: MediaPipe Face Detection (only if YuNet not available)
        elif self._mp_detector is not None:
            detections = self._detect_mediapipe(image, h, w)
        # 3. Tertiary fallback: OpenCV Haar Cascade (only as last resort if no models installed)
        else:
            detections = self._detect_opencv_fallback(image, h, w)

        # Filter by minimum face size and confidence
        valid_detections = []
        for det in detections:
            _, _, box_w, box_h = det.bbox
            if box_w >= self.min_face_size and box_h >= self.min_face_size and det.confidence >= self.min_confidence:
                valid_detections.append(det)

        # Sort by bounding box area descending (primary faces first)
        valid_detections.sort(key=lambda d: d.bbox[2] * d.bbox[3], reverse=True)

        # Re-assign face indices in sorted order
        for idx, det in enumerate(valid_detections):
            det.face_index = idx

        return valid_detections

    def _detect_yunet(self, image: np.ndarray, h: int, w: int) -> List[FaceDetection]:
        """Detect faces using YuNet deep learning model."""
        try:
            detector = cv2.FaceDetectorYN.create(
                self.yunet_model_path,
                "",
                (w, h),
                score_threshold=self.min_confidence,
                nms_threshold=0.3,
                top_k=5000
            )
            # Ensure 3-channel BGR
            if len(image.shape) == 2:
                bgr_image = cv2.cvtColor(image, cv2.COLOR_GRAY2BGR)
            elif image.shape[2] == 4:
                bgr_image = cv2.cvtColor(image, cv2.COLOR_BGRA2BGR)
            else:
                bgr_image = image

            detector.setInputSize((w, h))
            _, faces = detector.detect(bgr_image)

            if faces is None or len(faces) == 0:
                return []

            results: List[FaceDetection] = []
            for idx, f in enumerate(faces):
                score = float(f[14])
                if score < self.min_confidence:
                    continue

                x = int(max(0, f[0]))
                y = int(max(0, f[1]))
                box_w = int(min(w - x, f[2]))
                box_h = int(min(h - y, f[3]))

                if box_w < self.min_face_size or box_h < self.min_face_size:
                    continue

                # 5 landmarks: right_eye, left_eye, nose_tip, right_mouth, left_mouth
                landmarks = f[4:14].reshape((5, 2)).astype(np.float32)

                results.append(FaceDetection(
                    bbox=(x, y, box_w, box_h),
                    landmarks=landmarks,
                    confidence=score,
                    face_index=idx
                ))
            return results
        except Exception as e:
            logger.warning(f"YuNet detection error: {e}")
            return []

    def _detect_mediapipe(self, image: np.ndarray, h: int, w: int) -> List[FaceDetection]:
        """Detect faces using MediaPipe."""
        if len(image.shape) == 3 and image.shape[2] == 3:
            rgb_image = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
        else:
            rgb_image = image

        try:
            results = self._mp_detector.process(rgb_image)
        except Exception as e:
            logger.error(f"MediaPipe detection error: {e}")
            return []

        if not results.detections:
            return []

        face_detections: List[FaceDetection] = []
        for idx, raw_det in enumerate(results.detections):
            score = float(raw_det.score[0]) if raw_det.score else 0.0
            if score < self.min_confidence:
                continue

            box = raw_det.location_data.relative_bounding_box
            x = int(box.xmin * w)
            y = int(box.ymin * h)
            box_w = int(box.width * w)
            box_h = int(box.height * h)

            x = max(0, x)
            y = max(0, y)
            box_w = min(w - x, box_w)
            box_h = min(h - y, box_h)

            keypoints = raw_det.location_data.relative_keypoints
            if len(keypoints) >= 4:
                right_eye = np.array([keypoints[0].x * w, keypoints[0].y * h], dtype=np.float32)
                left_eye = np.array([keypoints[1].x * w, keypoints[1].y * h], dtype=np.float32)
                nose = np.array([keypoints[2].x * w, keypoints[2].y * h], dtype=np.float32)
                mouth = np.array([keypoints[3].x * w, keypoints[3].y * h], dtype=np.float32)

                eye_dist_x = (left_eye[0] - right_eye[0]) * 0.35
                eye_dist_y = (left_eye[1] - right_eye[1]) * 0.35
                mouth_right = np.array([mouth[0] - eye_dist_x, mouth[1] - eye_dist_y], dtype=np.float32)
                mouth_left = np.array([mouth[0] + eye_dist_x, mouth[1] + eye_dist_y], dtype=np.float32)

                landmarks = np.array([right_eye, left_eye, nose, mouth_right, mouth_left], dtype=np.float32)
            else:
                landmarks = np.array([
                    [x + box_w * 0.3, y + box_h * 0.38],
                    [x + box_w * 0.7, y + box_h * 0.38],
                    [x + box_w * 0.5, y + box_h * 0.55],
                    [x + box_w * 0.35, y + box_h * 0.75],
                    [x + box_w * 0.65, y + box_h * 0.75],
                ], dtype=np.float32)

            face_detections.append(FaceDetection(
                bbox=(x, y, box_w, box_h),
                landmarks=landmarks,
                confidence=score,
                face_index=idx,
                # MediaPipe gives no mouth corners (they are synthesised above) or, without
                # keypoints, the whole set is a box template: never real 5-point landmarks.
                landmarks_estimated=True,
            ))

        return face_detections

    def _detect_opencv_fallback(self, image: np.ndarray, h: int, w: int) -> List[FaceDetection]:
        """Strict Haar cascade fallback with minNeighbors=7 to eliminate false positives."""
        try:
            gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) if len(image.shape) == 3 else image
            cascade_path = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
            face_cascade = cv2.CascadeClassifier(cascade_path)
            boxes = face_cascade.detectMultiScale(
                gray,
                scaleFactor=1.1,
                minNeighbors=7,  # Strict threshold to suppress background clutter/leaves
                minSize=(max(60, self.min_face_size), max(60, self.min_face_size))
            )

            results: List[FaceDetection] = []
            for idx, (x, y, box_w, box_h) in enumerate(boxes):
                landmarks = np.array([
                    [x + box_w * 0.3, y + box_h * 0.38],
                    [x + box_w * 0.7, y + box_h * 0.38],
                    [x + box_w * 0.5, y + box_h * 0.55],
                    [x + box_w * 0.35, y + box_h * 0.75],
                    [x + box_w * 0.65, y + box_h * 0.75],
                ], dtype=np.float32)

                results.append(FaceDetection(
                    bbox=(int(x), int(y), int(box_w), int(box_h)),
                    landmarks=landmarks,
                    confidence=0.80,
                    face_index=idx,
                    landmarks_estimated=True,  # geometric template from the box, not a landmark model
                ))
            return results
        except Exception as e:
            logger.debug(f"OpenCV cascade fallback failed: {e}")
            return []
