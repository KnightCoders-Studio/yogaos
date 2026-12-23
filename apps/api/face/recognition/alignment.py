"""Face alignment using standard 5-point ArcFace affine transformation."""

import numpy as np
import cv2

# Standard ArcFace reference coordinates for 112x112 cropped face
# Ordering: [right_eye, left_eye, nose, right_mouth_corner, left_mouth_corner] (subject perspective)
# In image coordinates:
# (38.29, 51.70) is viewer's left eye
# (73.53, 51.50) is viewer's right eye
ARCFACE_REFERENCE_112 = np.array([
    [38.2946, 51.6963],
    [73.5318, 51.5014],
    [56.0252, 71.7366],
    [41.5493, 92.3655],
    [70.7299, 92.2041]
], dtype=np.float32)


def align_face_112(image: np.ndarray, landmarks: np.ndarray) -> np.ndarray:
    """
    Align face to canonical 112x112 template using 5 facial landmarks.

    Args:
        image: Source image as numpy array (H, W, C) or (H, W).
        landmarks: Facial keypoints array of shape (5, 2) with (x, y) coordinates.

    Returns:
        Aligned face image of shape (112, 112, 3) with dtype uint8.
    """
    if image is None or image.size == 0:
        raise ValueError("Cannot align empty or None image")

    if landmarks is None or landmarks.shape != (5, 2):
        raise ValueError(f"Expected landmarks with shape (5, 2), got {getattr(landmarks, 'shape', None)}")

    src_pts = landmarks.astype(np.float32)
    dst_pts = ARCFACE_REFERENCE_112

    # Estimate similarity/affine transformation matrix (rotation, translation, uniform scale)
    tform, _ = cv2.estimateAffinePartial2D(src_pts, dst_pts, method=cv2.LMEDS)

    if tform is None:
        # Fallback using standard least squares
        tform, _ = cv2.estimateAffinePartial2D(src_pts, dst_pts)

    if tform is None:
        # If transformation matrix cannot be computed, crop around landmarks and resize
        min_x = max(0, int(np.min(src_pts[:, 0]) - 20))
        min_y = max(0, int(np.min(src_pts[:, 1]) - 20))
        max_x = min(image.shape[1], int(np.max(src_pts[:, 0]) + 20))
        max_y = min(image.shape[0], int(np.max(src_pts[:, 1]) + 20))
        crop = image[min_y:max_y, min_x:max_x]
        if crop.size == 0:
            crop = cv2.resize(image, (112, 112))
        else:
            crop = cv2.resize(crop, (112, 112))
        if len(crop.shape) == 2:
            crop = cv2.cvtColor(crop, cv2.COLOR_GRAY2BGR)
        return crop.astype(np.uint8)

    # Perform affine warp to 112x112
    aligned = cv2.warpAffine(
        image,
        tform,
        (112, 112),
        flags=cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=(0, 0, 0)
    )

    if len(aligned.shape) == 2:
        aligned = cv2.cvtColor(aligned, cv2.COLOR_GRAY2BGR)

    return aligned.astype(np.uint8)
