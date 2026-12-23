"""Head-pose estimation from the 5 detector landmarks (ARCHITECTURE §3.7).

The pose is recovered with ``cv2.solvePnP`` against a generic, anthropometric 3D model of the
same five points the detector emits. With only five points and an average face the absolute
angles carry a few degrees of model error, but *changes* in pose relative to a per-session
baseline (what the active-liveness challenge engine consumes) are robust.

Coordinate frames
-----------------
The 3D model is expressed in a frame that coincides with the OpenCV camera frame when the
subject looks straight into the camera: ``+X`` = towards the viewer's right in the image,
``+Y`` = down, ``+Z`` = away from the camera. Units are millimetres, origin at the nose tip.
Landmark order matches :class:`recognition.interfaces.FaceDetection`: subject's right eye
(viewer-left) first, then subject's left eye, nose tip, subject's right mouth corner
(viewer-left), subject's left mouth corner (viewer-right).

The rotation returned by solvePnP (model -> camera) is decomposed as
``R = Ry(a) @ Rx(b) @ Rz(c)`` (intrinsic Y-X-Z: yaw about the vertical axis, then pitch, then
roll about the face's forward axis). In the camera frame a face's forward direction is
``(0, 0, -1)`` (towards the camera), so ``Ry(a)`` moves the nose towards image ``-x`` for
``a > 0``. The public angles are therefore:

* ``yaw   = -a``  -> **positive yaw = the subject turns to THEIR LEFT**, i.e. the nose moves
  towards the *viewer's right* (image ``+x``) in an un-mirrored camera image.
* ``pitch = -b``  -> **positive pitch = the subject looks UP** (nose moves towards image ``-y``).
* ``roll  = +c``  -> **positive roll = the head rotates clockwise as seen in the image**
  (the subject's left eye, on the viewer's right, drops); i.e. a tilt towards the subject's
  left shoulder.
"""

from __future__ import annotations

import logging
import math
from typing import Sequence

import cv2
import numpy as np

logger = logging.getLogger(__name__)

#: Generic 5-point face model (mm), same order as detector landmarks; see module docstring.
#: Values follow average adult anthropometry: inter-pupillary distance ~64 mm, eyes ~33 mm above
#: and ~30 mm behind the nose tip, mouth width ~50 mm, mouth corners ~30 mm below and ~22 mm
#: behind the nose tip.
FACE_MODEL_3D: np.ndarray = np.array(
    [
        [-32.0, -33.0, 30.0],   # subject's right eye (viewer-left)
        [32.0, -33.0, 30.0],    # subject's left eye (viewer-right)
        [0.0, 0.0, 0.0],        # nose tip
        [-25.0, 30.0, 22.0],    # subject's right mouth corner (viewer-left)
        [25.0, 30.0, 22.0],     # subject's left mouth corner (viewer-right)
    ],
    dtype=np.float64,
)


def camera_matrix(image_size: Sequence[int]) -> np.ndarray:
    """Pinhole intrinsics for an uncalibrated camera: focal length = image width, centred.

    Args:
        image_size: ``(height, width)`` in pixels.
    """
    h, w = float(image_size[0]), float(image_size[1])
    if h <= 0 or w <= 0:
        raise ValueError(f"image_size must be positive (h, w); got {tuple(image_size)}")
    return np.array([[w, 0.0, w / 2.0], [0.0, w, h / 2.0], [0.0, 0.0, 1.0]], dtype=np.float64)


def rotation_matrix(yaw: float, pitch: float, roll: float) -> np.ndarray:
    """Model->camera rotation for public (yaw, pitch, roll) angles in degrees.

    Exact inverse of the decomposition used by :func:`estimate_head_pose`; exposed so tests and
    synthetic-data tools use the same convention.
    """
    a, b, c = math.radians(-yaw), math.radians(-pitch), math.radians(roll)
    ca, sa, cb, sb, cc, sc = math.cos(a), math.sin(a), math.cos(b), math.sin(b), math.cos(c), math.sin(c)
    ry = np.array([[ca, 0.0, sa], [0.0, 1.0, 0.0], [-sa, 0.0, ca]])
    rx = np.array([[1.0, 0.0, 0.0], [0.0, cb, -sb], [0.0, sb, cb]])
    rz = np.array([[cc, -sc, 0.0], [sc, cc, 0.0], [0.0, 0.0, 1.0]])
    return ry @ rx @ rz


def _angles_from_rotation(rot: np.ndarray) -> tuple[float, float, float]:
    """Decompose ``R = Ry(a) Rx(b) Rz(c)`` and map to the public sign convention (degrees)."""
    a = math.atan2(rot[0, 2], rot[2, 2])
    b = math.asin(max(-1.0, min(1.0, -rot[1, 2])))
    c = math.atan2(rot[1, 0], rot[1, 1])
    return -math.degrees(a), -math.degrees(b), math.degrees(c)


def _validate_landmarks(landmarks: np.ndarray) -> np.ndarray:
    pts = np.asarray(landmarks, dtype=np.float64)
    if pts.shape != (5, 2):
        raise ValueError(f"landmarks must have shape (5, 2); got {pts.shape}")
    if not np.all(np.isfinite(pts)):
        raise ValueError("landmarks contain non-finite values")
    if np.linalg.norm(pts[1] - pts[0]) < 1.0:
        raise ValueError("degenerate landmarks: eye points coincide")
    return pts


def estimate_head_pose(landmarks: np.ndarray, image_size: Sequence[int]) -> tuple[float, float, float]:
    """Estimate ``(yaw, pitch, roll)`` in degrees from 5 detector landmarks.

    Uses ``cv2.solvePnP`` with ``SOLVEPNP_EPNP`` for the initial solution, then refines it with
    the iterative (Levenberg-Marquardt) solver seeded by that estimate. Sign convention (see
    module docstring): positive yaw = subject turns to their left, positive pitch = subject looks
    up, positive roll = clockwise in the image.

    Args:
        landmarks: ``(5, 2)`` pixel coordinates in detector order.
        image_size: ``(height, width)`` of the frame the landmarks belong to.

    Returns:
        ``(yaw, pitch, roll)`` in degrees.

    Raises:
        ValueError: Landmarks are malformed/degenerate or no physically valid pose was found.
    """
    pts = _validate_landmarks(landmarks)
    cam = camera_matrix(image_size)
    dist = np.zeros((4, 1), dtype=np.float64)
    image_points = pts.reshape(-1, 1, 2)

    ok, rvec, tvec = cv2.solvePnP(FACE_MODEL_3D, image_points, cam, dist, flags=cv2.SOLVEPNP_EPNP)
    if not ok:
        raise ValueError("solvePnP (EPnP) failed to find a pose")
    ok, rvec, tvec = cv2.solvePnP(
        FACE_MODEL_3D, image_points, cam, dist, rvec=rvec, tvec=tvec,
        useExtrinsicGuess=True, flags=cv2.SOLVEPNP_ITERATIVE,
    )
    if not ok or not np.all(np.isfinite(rvec)) or not np.all(np.isfinite(tvec)):
        raise ValueError("solvePnP (iterative refine) failed to find a pose")
    if float(tvec[2, 0]) <= 0.0:
        raise ValueError("solvePnP returned a pose behind the camera")

    rot, _ = cv2.Rodrigues(rvec)
    yaw, pitch, roll = _angles_from_rotation(rot)
    logger.debug("head pose yaw=%.1f pitch=%.1f roll=%.1f", yaw, pitch, roll)
    return yaw, pitch, roll
