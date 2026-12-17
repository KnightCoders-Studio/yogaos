import io
import json
import os
import re
import sys
import wave
from typing import Any, Dict, List, Tuple

import numpy as np
import onnxruntime as ort
import phonemizer
from kokoro_onnx import Kokoro


def load_kokoro(model_dir: str) -> Kokoro:
    model_path = os.path.join(model_dir, "kokoro-v1.0.int8.onnx")
    if not os.path.exists(model_path):
        model_path = os.path.join(model_dir, "kokoro-v1.0.onnx")
    voices_path = os.path.join(model_dir, "voices-v1.0.bin")

    if not os.path.exists(model_path) or not os.path.exists(voices_path):
        raise FileNotFoundError(
            f"Kokoro model files not found in '{model_dir}'. Expected kokoro-v1.0.int8.onnx (or kokoro-v1.0.onnx) and voices-v1.0.bin."
        )

    opts = ort.SessionOptions()
    opts.intra_op_num_threads = min(4, os.cpu_count() or 4)
    opts.inter_op_num_threads = 1
    session = ort.InferenceSession(model_path, sess_options=opts, providers=["CPUExecutionProvider"])
    return Kokoro.from_session(session, voices_path)


def phonemize_clean(kokoro: Kokoro, text: str, lang: str) -> str:
    raw = phonemizer.phonemize(
        text.strip(),
        lang,
        preserve_punctuation=True,
        with_stress=True,
        language_switch="remove-flags",
    )
    return "".join(ch for ch in raw if ch in kokoro.tokenizer.vocab).strip()


def synthesize_audio(
    kokoro: Kokoro, text: str, language: str, voice_id: str, speed: float
) -> Tuple[np.ndarray, int]:
    available = set(kokoro.get_voices())
    if voice_id not in available:
        raise ValueError(f"Voice '{voice_id}' is not available in voices-v1.0.bin")

    if language == "hinglish":
        # Split Devanagari vs Latin runs so Hindi words use Hindi G2P and English/Sanskrit words use English G2P
        parts = re.findall(r"[\u0900-\u097F\s,।.!?]+|[^\u0900-\u097F]+", text)
        hi_voice = voice_id if voice_id.startswith(("hf_", "hm_")) else "hf_alpha"
        en_voice = voice_id if not voice_id.startswith(("hf_", "hm_")) else "af_bella"
        chunks: List[np.ndarray] = []
        sr = 24000
        for part in parts:
            segment = part.strip()
            if not segment:
                continue
            has_dev = bool(re.search(r"[\u0900-\u097F]", segment))
            seg_lang = "hi" if has_dev else "en-us"
            seg_voice = hi_voice if has_dev else en_voice
            ph = phonemize_clean(kokoro, segment, seg_lang)
            if not ph:
                continue
            samples, sr = kokoro.create(ph, voice=seg_voice, speed=speed, lang=seg_lang, is_phonemes=True)
            chunks.append(samples)
            chunks.append(np.zeros(int(sr * 0.06), dtype=samples.dtype))
        if not chunks:
            raise ValueError("Input text produced no speakable phonemes")
        return np.concatenate(chunks), sr

    espeak_lang = "hi" if language == "hi" else ("en-gb" if language == "en-gb" else "en-us")
    ph = phonemize_clean(kokoro, text, espeak_lang)
    if not ph:
        raise ValueError("Input text produced no speakable phonemes")
    return kokoro.create(ph, voice=voice_id, speed=speed, lang=espeak_lang, is_phonemes=True)


def samples_to_wav_bytes(samples: np.ndarray, sample_rate: int) -> bytes:
    clipped = np.clip(samples, -1.0, 1.0)
    pcm16 = (clipped * 32767.0).astype(np.int16)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm16.tobytes())
    return buf.getvalue()


def main() -> None:
    model_dir = os.environ.get("TTS_MODEL_DIR", os.path.abspath("tts-models"))
    kokoro = load_kokoro(model_dir)
    sys.stdout.write(json.dumps({"ready": True}) + "\n")
    sys.stdout.flush()

    import base64

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req: Dict[str, Any] = {}
        try:
            req = json.loads(line)
            req_id = req["id"]
            samples, sr = synthesize_audio(
                kokoro,
                req["text"],
                req["language"],
                req["voiceId"],
                float(req.get("speed", 0.95)),
            )
            wav_bytes = samples_to_wav_bytes(samples, sr)
            duration_ms = max(1, round((len(samples) / sr) * 1000))
            resp = {
                "id": req_id,
                "ok": True,
                "mimeType": "audio/wav",
                "durationMs": duration_ms,
                "audioBase64": base64.b64encode(wav_bytes).decode("ascii"),
            }
        except Exception as exc:
            resp = {"id": req.get("id"), "ok": False, "error": str(exc)}
        sys.stdout.write(json.dumps(resp) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
