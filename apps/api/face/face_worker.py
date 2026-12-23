"""Face engine of camera attendance: JSON lines on stdin, one JSON line per request on stdout.

    {"id", "op": "enroll", "frames": [jpeg base64]}                 -> {"vectors": [[512 floats], ...]}
    {"id", "op": "scan", "frames": [...], "timestamps": [seconds]}  -> {"verdict": "LIVE", "vector": [...]} or
                                                                       {"verdict": "RETRY" | "SPOOF" | "NO_FACE", "reason"}

It keeps nothing: photos live only for the request, and the API compares and stores the vectors. The
recognition package comes from the studio owner's Hotel-Management project (face_engine).
"""
import base64
import json
import os
import sys

import cv2
import numpy as np

from recognition.adapters.adaface import AdaFaceAdapter
from recognition.liveness.burst import BurstFrame, evaluate_burst
from recognition.liveness.passive import PassiveLivenessEngine, usability_reasons
from recognition.liveness.temporal import landmark_geometry
from recognition.quality import assess_face_quality
from recognition.settings import get_settings

THUMB = 24
S = get_settings()


class Rejected(ValueError):
    """A photo the person can fix; the message is shown to them."""


def decode(data: str) -> np.ndarray:
    image = cv2.imdecode(np.frombuffer(base64.b64decode(data), np.uint8), cv2.IMREAD_COLOR)
    if image is None or max(image.shape[:2]) > 2000:
        raise Rejected("The photo could not be read. Try again.")
    return image


def enroll(adapter: AdaFaceAdapter, frames: list) -> dict:
    vectors = []
    for data in frames:
        image = decode(data)
        faces = adapter.detect_faces(image)
        if not faces:
            raise Rejected("No face found. Look at the camera in good light.")
        if len(faces) > 1:
            raise Rejected("More than one face is in view. Only the student should be in front of the camera.")
        aligned = adapter.align_face(image, faces[0].landmarks)
        report = assess_face_quality(image, faces[0], aligned)
        if usability_reasons(faces[0], report, S) or report.status == "poor":
            raise Rejected("The photo is not clear enough. Come closer and face the light.")
        vectors.append(adapter.generate_embedding(aligned).vector)
    if any(1 - float(np.dot(vectors[0], v)) >= S.FACE_MATCH_THRESHOLD_ADAFACE for v in vectors[1:]):
        raise Rejected("The photos do not look like the same person. Try again.")
    return {"vectors": [[round(float(x), 6) for x in v] for v in vectors]}


def scan(adapter: AdaFaceAdapter, engine: PassiveLivenessEngine, frames: list, timestamps: list) -> dict:
    images = [decode(f) for f in frames]
    if len({i.shape for i in images}) > 1:
        return {"verdict": "RETRY", "reason": "frame_size_mismatch"}
    evidence, grays, vectors, faces_seen = [], [], [], 0
    for index, image in enumerate(images):
        faces = adapter.detect_faces(image)  # largest first: the person standing closest
        faces_seen = max(faces_seen, len(faces))
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        item = BurstFrame(index=index, timestamp=float(timestamps[index]), faces_detected=len(faces))
        if faces:
            face = faces[0]
            x, y, w, h = item.bbox = tuple(int(v) for v in face.bbox)
            crop = gray[y:y + h, x:x + w].astype(np.int16)
            diffs = [float(np.mean(np.abs(crop - g[y:y + h, x:x + w].astype(np.int16)))) for g in grays]
            item.min_mad = min(diffs, default=None)
            item.frozen = item.min_mad is not None and item.min_mad < S.LIVENESS_BURST_FROZEN_MAD
            aligned = adapter.align_face(image, face.landmarks)
            report = assess_face_quality(image, face, aligned)
            item.quality, item.unusable = float(report.score), usability_reasons(face, report, S)
            score = engine.raw_score(image, face)
            if score is not None:
                item.live, item.spoof, item.model_id = float(score.live_probability), float(score.spoof_probability), score.model_id
            item.geometry = landmark_geometry(face.landmarks)
            item.inter_ocular_px = float(np.linalg.norm(face.landmarks[1] - face.landmarks[0]))
            if not item.frozen and not item.unusable:
                vector = adapter.generate_embedding(aligned).vector
                # One burst must show one person; who it is gets decided by the API.
                same = not vectors or 1 - float(np.dot(vectors[0], vector)) < S.FACE_MATCH_THRESHOLD_ADAFACE
                item.identity = "person:same" if same else "person:other"
                vectors.append(vector)
        grays.append(gray)
        evidence.append(item)
    seen = [e for e in evidence if e.has_face]
    if not seen:
        return {"verdict": "NO_FACE", "reason": "no_face"}
    x, y, w, h = seen[0].bbox
    thumbs = []
    for item, gray in zip(evidence, grays):
        if item.has_face:
            t = cv2.resize(gray[y:y + h, x:x + w], (THUMB, THUMB), interpolation=cv2.INTER_AREA).astype(np.float32)
            thumbs.append(t - float(t.mean()))
    spread = max((float(np.mean(np.abs(a - b))) for i, a in enumerate(thumbs) for b in thumbs[:i]), default=None)
    verdict = evaluate_burst(evidence, S, model_available=engine.available, still_spread=spread)
    status = verdict.liveness.liveness_status.value
    out = {"faces": faces_seen, "score": verdict.stats["pad_median"], "reason": verdict.retry_reason or verdict.liveness.reasons[0]}
    if status == "LIVE" and verdict.person_id:
        mean = np.mean(vectors, axis=0)
        return {**out, "verdict": "LIVE", "vector": [round(float(v), 6) for v in mean / np.linalg.norm(mean)]}
    return {**out, "verdict": "SPOOF" if status == "SPOOF" else "RETRY"}


def main() -> None:
    adapter = AdaFaceAdapter(model_path=os.path.join(os.environ["FACE_MODEL_DIR"], "adaface_ir_50.onnx"))
    adapter.load_model()
    engine = PassiveLivenessEngine.from_settings(S)
    if not engine.available:
        sys.exit(f"Photo check model could not be loaded: {engine.load_error}")
    print(json.dumps({"ready": True}), flush=True)
    for line in sys.stdin:
        request = json.loads(line)
        try:
            result = enroll(adapter, request["frames"]) if request["op"] == "enroll" else scan(adapter, engine, request["frames"], request["timestamps"])
            reply = {"ok": True, **result}
        except Rejected as error:
            reply = {"ok": False, "userError": str(error)}
        except Exception as error:  # one bad request must not stop the engine
            reply = {"ok": False, "error": f"{type(error).__name__}: {error}"}
        print(json.dumps({"id": request["id"], **reply}), flush=True)


if __name__ == "__main__":
    main()
