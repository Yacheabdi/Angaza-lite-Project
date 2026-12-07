import { useEffect, useState } from "react";
import { api, apiText } from "../api.js";
export default function Analytics() {
const [data, setData] = useState({ daily: [], summary: {} });
const [error, setError] = useState("");
useEffect(() => {
api("/api/reports/daily").then(setData).catch((error) => setError(error.message));
}, []);
const download = async () => {
const csv = await apiText("/api/reports/daily/csv");
const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
const link = document.createElement("a");
link.href = url;
link.download = "angaza-daily.csv";
link.click();
URL.revokeObjectURL(url);
};
const max = Math.max(1, ...data.daily.map((row) => row.total || 0));
return (
<div>
<div className="page-head">
<div>
<h1>Analytics</h1>
<p>Daily alert counts from the local SQLite database.</p>
</div>
<button className="btn btn-secondary" onClick={download}>Download CSV</button>
</div>
{error && <div className="error">{error}</div>}
<div className="grid grid-3">
<div className="card"><div className="muted">Total alerts</div><div
className="stat">{data.summary.total || 0}</div></div>
<div className="card"><div className="muted">Acknowledged</div><div
className="stat">{data.summary.acknowledged || 0}</div></div>
<div className="card"><div className="muted">Days with activity</div><div
className="stat">{data.daily.length}</div></div>
</div>
<div className="card" style={{ marginTop: 16 }}>
<h3>Alerts per day</h3>
{!data.daily.length && <p className="muted">No alerts recorded yet.</p>}
<div className="bar-chart">
{data.daily.slice().reverse().map((row) => (
<div className="bar" key={row.day} style={{ height: `${Math.max(2, (row.total / max) * 100)}
%` }}>
<span className="bar-label">{row.day.slice(5)}</span>
</div>
))}
</div>
</div>
</div>
);
}