import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import DetectionOverlay from "./DetectionOverlay.jsx";

export default function LiveView({ detections, connected }) {
  const [cameras, setCameras] = useState([]);
  const [selected, setSelected] = useState(null);
  const [streamError, setStreamError] = useState("");
  const [detectError, setDetectError] = useState("");
  const [localPayload, setLocalPayload] = useState(null);
  const [measuredFps, setMeasuredFps] = useState(0);
  const videoRef = useRef(null);

  useEffect(() => {
    api("/api/cameras")
      .then((rows) => {
        setCameras(rows);
        setSelected((current) => current || rows[0] || null);
      })
      .catch((error) => setStreamError(error.message));
  }, []);

  useEffect(() => {
    let stream;
    let cancelled = false;
    const start = async () => {
      setStreamError("");
      const video = videoRef.current;
      if (!video || !selected) return;
      if (selected.source.startsWith("webcam:")) {
        const index = Number(selected.source.split(":")[1] || 0);
        const devices = await navigator.mediaDevices.enumerateDevices();
        const inputs = devices.filter((device) => device.kind === "videoinput");
        const constraints = inputs[index]
          ? {
              video: {
                deviceId: { exact: inputs[index].deviceId },
                width: { ideal: 640 },
                height: { ideal: 480 },
                frameRate: { ideal: 30, min: 15 },
              },
            }
          : {
              video: {
                width: { ideal: 640 },
                height: { ideal: 480 },
                frameRate: { ideal: 30, min: 15 },
              },
            };
        const media = await navigator.mediaDevices.getUserMedia(constraints);
        if (cancelled) {
          media.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = media;
        video.srcObject = stream;
      } else if (selected.source.startsWith("http")) {
        if (stream) stream.getTracks().forEach((track) => track.stop());
        video.srcObject = null;
        video.src = selected.source;
      } else {
        setStreamError("Use webcam:0, webcam:1, or an http video URL. RTSP needs a MediaMTX bridge.");
      }
    };
    start().catch((error) => setStreamError(error.message));

    return () => {
      cancelled = true;
      if (stream) stream.getTracks().forEach((track) => track.stop());
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [selected?.id, selected?.source]);

  // Non-overlapping >15 FPS capture loop feeding both the 10s RAM buffer and AI inference
  useEffect(() => {
    if (!selected) return undefined;
    let cancelled = false;
    const targetFps = Math.max(15, Number(selected.fps_limit) || 20);
    const targetDelayMs = 1000 / targetFps;
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const ctx = canvas.getContext("2d");

    let frameCounter = 0;
    let windowStart = performance.now();

    const step = async () => {
      if (cancelled) return;
      const started = performance.now();
      const video = videoRef.current;

      if (video && video.readyState >= 2) {
        ctx.drawImage(video, 0, 0, 640, 480);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.65));
        if (blob && !cancelled) {
          const form = new FormData();
          form.append("camera_id", selected.id);
          form.append("frame", blob, "frame.jpg");
          try {
            const payload = await api("/api/detect", { method: "POST", body: form });
            if (!cancelled) {
              setLocalPayload(payload);
              setDetectError("");
              frameCounter += 1;
              const nowPerf = performance.now();
              if (nowPerf - windowStart >= 1000) {
                setMeasuredFps(Number(((frameCounter * 1000) / (nowPerf - windowStart)).toFixed(1)));
                frameCounter = 0;
                windowStart = nowPerf;
              }
            }
          } catch (error) {
            if (!cancelled) setDetectError(error.message);
          }
        }
      }

      if (cancelled) return;
      const elapsed = performance.now() - started;
      const waitMs = Math.max(0, targetDelayMs - elapsed);
      setTimeout(step, waitMs);
    };

    const timer = setTimeout(step, 100);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [selected?.id, selected?.fps_limit]);

  const payload = detections[selected?.id] || localPayload;

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Live View</h1>
          <p>
            Frames feed the 10-sec rolling buffer and run offline face + pose + fire detection in real time.
          </p>
        </div>
        {cameras.length > 0 && (
          <select
            value={selected?.id || ""}
            onChange={(event) =>
              setSelected(cameras.find((camera) => camera.id === event.target.value))
            }
          >
            {cameras.map((camera) => (
              <option key={camera.id} value={camera.id}>
                {camera.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {streamError && <div className="error">{streamError}</div>}
      {detectError && <div className="error">Detection: {detectError}</div>}

      {!selected ? (
        <div className="card">
          <p className="muted">
            No cameras yet. Go to Cameras to add webcam:0 or a sample video URL.
          </p>
        </div>
      ) : (
        <div className="grid grid-2">
          <div className="video-card">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              controls={!selected.source.startsWith("webcam:")}
            />
            <span className="badge">
              <span className={`status-dot ${connected ? "" : "off"}`} />
              {selected.name} · {measuredFps || selected.fps_limit} fps
            </span>
            <DetectionOverlay payload={payload} />
          </div>

          <div className="card">
            <h3>Current tracks &amp; actions</h3>
            {payload?.available === false && (
              <div className="notice">
                Face model not loaded. Start the Python service with InsightFace models for face recognition.
              </div>
            )}
            {payload?.fire?.detected && (
              <div className="error">
                Fire / Smoke signature detected ({Math.round((payload.fire.confidence || 0) * 100)}%, flicker{" "}
                {payload.fire.flicker})
              </div>
            )}
            {!payload?.tracks?.length && (
              <p className="muted">No tracked faces in the latest frame.</p>
            )}
            {payload?.tracks?.map((track) => (
              <div className="row" key={track.id}>
                <span>
                  {track.identity?.label} · {track.identity?.name}
                  {track.pose ? ` (${track.pose})` : ""}
                </span>
                <span className="muted">
                  {track.id.slice(-8)} · {Math.round((track.confidence || 0) * 100)}%
                </span>
              </div>
            ))}
            <div className="row" style={{ marginTop: 14 }}>
              <span className="muted">Pose model</span>
              <span>
                {payload?.pose_available ? payload.pose_backend || "enabled" : "not loaded"}
              </span>
            </div>
            <div className="row">
              <span className="muted">Fire detector</span>
              <span>{payload?.fire_available ? "active (offline)" : "off"}</span>
            </div>
            <div className="row">
              <span className="muted">Source</span>
              <span>{selected.source}</span>
            </div>
            <div className="row">
              <span className="muted">Sample rate</span>
              <span>{measuredFps ? `${measuredFps} fps live` : `${selected.fps_limit} fps target`}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
