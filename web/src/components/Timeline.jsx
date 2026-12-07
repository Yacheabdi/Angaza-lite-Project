import { useEffect, useState } from "react";
import { api } from "../api.js";
export default function Timeline() {
const [alerts, setAlerts] = useState([]);
const [total, setTotal] = useState(0);
const [search, setSearch] = useState("");
const [type, setType] = useState("all");
const [offset, setOffset] = useState(0);
const [selected, setSelected] = useState(null);
useEffect(() => {
const params = new URLSearchParams({ limit: 20, offset });
if (search) params.set("identity", search);
if (type !== "all") params.set("type", type);
api(`/api/alerts?${params}`).then((result) => {
setAlerts(result.alerts);
setTotal(result.total);
}).catch(() => {});
}, [search, type, offset]);
return (
<div>
<div className="page-head">
<div>
<h1>Event Timeline</h1>
<p>Search the stored alert history.</p>
</div>
</div>
<div className="toolbar">
<input placeholder="Search identity..." value={search} onChange={(event) =>
{ setSearch(event.target.value); setOffset(0); }} />
<select value={type} onChange={(event) => { setType(event.target.value); setOffset(0); }}>
<option value="all">All types</option>
<option value="UNKNOWN">Unknown</option>
<option value="WATCHLIST">Watchlist</option>
<option value="UNCERTAIN">Uncertain</option>
</select>
<span className="muted">{total} events</span>
</div>
<div className="card">
<table>
<thead><tr><th>Time</th><th>Identity</th><th>Type</th><th>Camera</th><th>Confidence</th><th></
th></tr></thead>
<tbody>
{alerts.map((alert) => (
<tr key={alert.id}>
<td>{new Date(alert.created_at).toLocaleString()}</td>
<td>{alert.identity}</td>
<td>{alert.alert_type}</td>
<td className="muted">{(alert.camera_id || "").slice(0, 8) || "—"}</td>
<td>{Math.round((alert.confidence || 0) * 100)}%</td>
<td>{alert.crop && <button className="btn btn-secondary btn-small" onClick={() =>
setSelected(alert)}>View</button>}</td>
</tr>
))}
{!alerts.length && <tr><td colSpan="6" className="muted">No matching events.</td></tr>}
</tbody>
</table>
<div className="actions" style={{ marginTop: 16 }}>
<button className="btn btn-secondary btn-small" disabled={offset === 0} onClick={() =>
setOffset(Math.max(0, offset - 20))}>Previous</button>
<button className="btn btn-secondary btn-small" disabled={offset + 20 >= total} onClick={() =>
setOffset(offset + 20)}>Next</button>
</div>
</div>
{selected && (
<div className="modal-backdrop" onClick={() => setSelected(null)}>
<div className="modal" onClick={(event) => event.stopPropagation()}>
<div className="row"><h3>{selected.identity}</h3><button className="btn btn-secondary btn-
small" onClick={() => setSelected(null)}>Close</button></div>
<img src={`/static/${selected.crop}`} alt="alert crop" style={{ width: "100%", borderRadius:
12 }} />
</div>
</div>
)}
</div>
);
}