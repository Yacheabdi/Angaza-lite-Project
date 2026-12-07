import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import DetectionOverlay from "./DetectionOverlay.jsx";
export default function LiveView({ detections, connected }) {
const [cameras, setCameras] = useState([]);
const [selected, setSelected] = useState(null);
const [streamError, setStreamError] = useState("");
const [detectError, setDetectError] = useState("");
const [localPayload, setLocalPayload] = useState(null);
const videoRef = useRef(null);
useEffect(() => {
api("/api/cameras").then((rows) => {
setCameras(rows);
setSelected((current) => current || rows[0] || null);
}).catch((error) => setStreamError(error.message));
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
? { video: { deviceId: { exact: inputs[index].deviceId }, width: { ideal: 640 }, height:
{ ideal: 480 } } }
: { video: { width: { ideal: 640 }, height: { ideal: 480 } } };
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
useEffect(() => {
if (!selected) return undefined;
const delay = Math.max(250, 1000 / (selected.fps_limit || 4));
const timer = setInterval(() => {
const video = videoRef.current;
if (!video || video.readyState < 2) return;
const canvas = document.createElement("canvas");
canvas.width = 640;
canvas.height = 480;
canvas.getContext("2d").drawImage(video, 0, 0, 640, 480);
canvas.toBlob(async (blob) => {
if (!blob) return;
const form = new FormData();
form.append("camera_id", selected.id);
form.append("frame", blob, "frame.jpg");
try {
const payload = await api("/api/detect", { method: "POST", body: form });
setLocalPayload(payload);
setDetectError("");
} catch (error) {
setDetectError(error.message);
}
}, "image/jpeg", 0.7);
}, delay);
return () => clearInterval(timer);
}, [selected?.id, selected?.fps_limit]);
const payload = detections[selected?.id] || localPayload;
return (
<div>
<div className="page-head">
<div>
<h1>Live View</h1>
<p>Frames are sampled from the browser, analysed by the AI service, and boxes arrive over
Socket.IO.</p>
</div>
{cameras.length > 0 && (
<select value={selected?.id || ""} onChange={(event) => setSelected(cameras.find((camera) =>
camera.id === event.target.value))}>
{cameras.map((camera) => <option key={camera.id} value={camera.id}>{camera.name}</option>)}
</select>
)}
</div>
{streamError && <div className="error">{streamError}</div>}
{detectError && <div className="error">Detection: {detectError}</div>}
{!selected ? (
<div className="card"><p className="muted">No cameras yet. Go to Cameras to add webcam:0 or a
sample video URL.</p></div>
) : (
<div className="grid grid-2">
<div className="video-card">
<video ref={videoRef} autoPlay playsInline muted controls={!
selected.source.startsWith("webcam:")} />
<span className="badge"><span className={`status-dot ${connected ? "" : "off"}`} /
>{selected.name}</span>
<DetectionOverlay payload={payload} />
</div>
<div className="card">
<h3>Current tracks</h3>
{payload?.available === false && <div className="notice">AI model not loaded. Start the
Python service and install its model to see real faces.</div>}
{!payload?.tracks?.length && <p className="muted">No faces detected in the latest frame.</p>}
{payload?.tracks?.map((track) => (
<div className="row" key={track.id}>
<span>{track.identity?.label} · {track.identity?.name}</span>
<span className="muted">{Math.round((track.confidence || 0) * 100)}%</span>
</div>
))}
<div className="row" style={{ marginTop: 14 }}>
<span className="muted">Source</span>
<span>{selected.source}</span>
</div>
<div className="row">
<span className="muted">Sample rate</span>
<span>{selected.fps_limit} fps</span>
</div>
</div>
</div>
)}
</div>
);
}