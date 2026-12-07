import { useEffect, useState } from "react";
import { api } from "../api.js";
export default function ZoneEditor() {
const [cameras, setCameras] = useState([]);
const [cameraId, setCameraId] = useState("");
const [zones, setZones] = useState([]);
const [points, setPoints] = useState([]);
const [name, setName] = useState("");
const [error, setError] = useState("");
useEffect(() => {
api("/api/cameras").then((rows) => {
setCameras(rows);
setCameraId((current) => current || rows[0]?.id || "");
}).catch((error) => setError(error.message));
}, []);
useEffect(() => {
if (!cameraId) return;
api(`/api/zones/cameras/${cameraId}/zones`).then(setZones).catch((error) => setError(error.message));
}, [cameraId]);
const addPoint = (event) => {
const rect = event.currentTarget.getBoundingClientRect();
const x = (event.clientX - rect.left) / rect.width;
const y = (event.clientY - rect.top) / rect.height;
setPoints((current) => [...current, [Number(x.toFixed(4)), Number(y.toFixed(4))]]);
};
const save = async () => {
setError("");
try {
await api(`/api/zones/cameras/${cameraId}/zones`, {
method: "POST",
body: JSON.stringify({ name: name || `Zone ${zones.length + 1}`, points })
});
setPoints([]);
setName("");
const rows = await api(`/api/zones/cameras/${cameraId}/zones`);
setZones(rows);
} catch (err) {
setError(err.message);
}
};
const remove = async (id) => {
await api(`/api/zones/${id}`, { method: "DELETE" });
setZones((current) => current.filter((zone) => zone.id !== id));
};
const polygon = points.map((point) => `${point[0] * 100},${point[1] * 100}`).join(" ");
return (
<div>
<div className="page-head">
<div><h1>Zone Editor</h1><p>Click at least three points to draw an alert zone. Points are saved
as 0–1 ratios, so they work at any resolution.</p></div>
</div>
{error && <div className="error">{error}</div>}
<div className="grid grid-2">
<div>
<div className="toolbar">
<select value={cameraId} onChange={(event) => { setCameraId(event.target.value);
setPoints([]); }}>
{cameras.map((camera) => <option key={camera.id} value={camera.id}>{camera.name}</option>)}
</select>
<input placeholder="Zone name" value={name} onChange={(event) =>
setName(event.target.value)} />
</div>
<svg className="zone-svg" viewBox="0 0 100 100" preserveAspectRatio="none" onClick={addPoint}>
{zones.map((zone) => (
<polygon key={zone.id} points={zone.points.map((point) => `${point[0] * 100},${point[1] *
100}`).join(" ")} fill="rgba(37,99,235,.18)" stroke="#3b82f6" strokeWidth="0.6" />
))}
{points.length > 2 && <polygon points={polygon} fill="rgba(168,85,247,.25)" stroke="#a855f7"
strokeWidth="0.7" />}
{points.map((point, index) => <circle key={index} cx={point[0] * 100} cy={point[1] * 100}
r="1.2" fill="#f8fafc" />)}
</svg>
<div className="actions" style={{ marginTop: 12 }}>
<button className="btn" onClick={save} disabled={!cameraId || points.length < 3}>Save zone</
button>
<button className="btn btn-secondary" onClick={() => setPoints([])}>Clear points</button>
</div>
</div>
<div className="card">
<h3>Zones for this camera ({zones.length})</h3>
{!zones.length && <p className="muted">No zones yet. With no zones, every detected face is
eligible for alerts.</p>}
{zones.map((zone) => (
<div className="row" key={zone.id}>
<div>
<div>{zone.name}</div>
<div className="muted">{zone.points.length} points</div>
</div>
<button className="btn btn-danger btn-small" onClick={() => remove(zone.id)}>Delete</
button>
</div>
))}
</div>
</div>
</div>
);
}