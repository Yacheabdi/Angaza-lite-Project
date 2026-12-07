import os
import time
from typing import List

import cv2
import numpy as np
from fastapi import FastAPI, File, UploadFile
from fastapi.middleware.cors import CORSMiddleware
app = FastAPI(title="Angaza Lite AI")
app.add_middleware(
CORSMiddleware,
allow_origins=["*"],
allow_methods=["*"],
allow_headers=["*"],
)
_face_app = None
_model_error = None
_model_error_at = 0.0
MODEL_RETRY_SECONDS = 10.0
def model_root():
    override = os.getenv("INSIGHTFACE_ROOT")
    if override:
        return override
    base = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "data"))
    nested = os.path.join(base, "angaza_data", "models")
    if os.path.isdir(os.path.join(nested, "models", "buffalo_l")):
        return nested
    return base
def face_app():
    global _face_app, _model_error, _model_error_at
    if _face_app is not None:
        return _face_app
    if _model_error is not None and time.monotonic() - _model_error_at < MODEL_RETRY_SECONDS:
        raise RuntimeError(_model_error)
    try:
        from insightface.app import FaceAnalysis

        root = model_root()
        analyzer = FaceAnalysis(name="buffalo_l", root=root, providers=["CPUExecutionProvider"])
        analyzer.prepare(ctx_id=0, det_size=(640, 640))
        _face_app = analyzer
        _model_error = None
        return _face_app
    except Exception as exc:
        _model_error = str(exc)
        _model_error_at = time.monotonic()
        raise

def decode(data: bytes):
    array = np.frombuffer(data, np.uint8)
    image = cv2.imdecode(array, cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("Invalid image")
    return image
def normalize(vector):
    value = np.asarray(vector, dtype=np.float32)
    norm = np.linalg.norm(value)
    return (value / norm).tolist() if norm else value.tolist()
@app.get("/health")
def health():
    try:
        face_app()
        return {"available": True, "model": "buffalo_l"}
    except Exception as exc:
        return {"available": False, "error": str(exc)}

@app.post("/embed")
async def embed(files: List[UploadFile] = File(...)):
    try:
        analyzer = face_app()
        embeddings = []
        for upload in files:
            image = decode(await upload.read())
            faces = analyzer.get(image)
            if not faces:
                continue
            best = max(faces, key=lambda face: float((face.bbox[2] - face.bbox[0]) * (face.bbox[3] -
face.bbox[1])))
            embeddings.append(normalize(best.embedding))
        return {"embeddings": embeddings, "count": len(embeddings), "available": True}
    except Exception as exc:
        return {"embeddings": [], "count": 0, "available": False, "error": str(exc)}
@app.post("/detect")
async def detect(frame: UploadFile = File(...)):
    try:
        analyzer = face_app()
        image = decode(await frame.read())
        height, width = image.shape[:2]
        faces = analyzer.get(image)
        result = []
        for face in faces:
             box = [float(value) for value in face.bbox[:4]]
             result.append({
                "box": box,
                "embedding": normalize(face.embedding),
                "score": float(face.det_score),
                "age": int(face.age) if getattr(face, "age", None) is not None else None,
            })
        return {"faces": result, "width": width, "height": height, "available": True}
    except Exception as exc:
        return {"faces": [], "width": 640, "height": 480, "available": False, "error": str(exc)}
