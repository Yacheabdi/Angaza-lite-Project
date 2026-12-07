import { useEffect, useState } from "react";
import { api } from "../api.js";
export default function AlertFeed({ alerts, setAlerts, connected }) {
const [filter, setFilter] = useState("all");
useEffect(() => {
api("/api/alerts?limit=60").then((result) => setAlerts(result.alerts)).catch(() => {});
}, [setAlerts]);
const visible = alerts.filter((alert) => filter === "all" || alert.alert_type === filter);
const acknowledge = async (id) => {
await api(`/api/alerts/${id}/ack`, { method: "POST" });
setAlerts((current) => current.map((alert) => alert.id === id ? { ...alert, acknowledged: 1 } :
alert));
};
return (
<div>
<div className="page-head">
<div>
<h1>Live Alert Feed</h1>
<p>Alerts are stored in SQLite and pushed instantly over Socket.IO.</p>
</div>
<select value={filter} onChange={(event) => setFilter(event.target.value)}>
<option value="all">All alerts</option>
<option value="UNKNOWN">Unknown</option>
<option value="WATCHLIST">Watchlist</option>
<option value="UNCERTAIN">Uncertain</option>
</select>
</div>
<div className="card alert-feed">
{!visible.length && <p className="muted">No alerts yet. Stand in front of the camera for two
matching frames.</p>}
{visible.map((alert) => (
<div className="alert-item" key={alert.id}>
{alert.crop && <img src={`/static/${alert.crop}`} alt="face crop" />}
<div className="alert-meta">
<div className="alert-title">{alert.alert_type} · {alert.identity}</div>
<div className="alert-time">{new Date(alert.created_at).toLocaleString()} ·
{alert.camera_id}</div>
<div className="muted">Confidence {Math.round((alert.confidence || 0) * 100)}%</div>
</div>
{!alert.acknowledged && <button className="btn btn-secondary btn-small" onClick={() =>
acknowledge(alert.id)}>Ack</button>}
</div>
))}
</div>
{!connected && <p className="muted" style={{ marginTop: 12 }}>Realtime link is offline — reconnect
the Node server.</p>}
</div>
);
}