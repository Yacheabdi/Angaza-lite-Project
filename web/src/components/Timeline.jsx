import { useEffect, useState } from "react";
import { api } from "../api.js";

const snapshotUrl = (alert) => {
  if (alert.snapshot) return `/alerts/clips/${alert.snapshot}`;
  if (alert.crop) return `/static/${alert.crop}`;
  return null;
};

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
    api(`/api/alerts?${params}`)
      .then((result) => {
        setAlerts(result.alerts);
        setTotal(result.total);
      })
      .catch(() => {});
  }, [search, type, offset]);

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Event Timeline</h1>
          <p>Search stored alerts and click any event to play its 10-second clip.</p>
        </div>
      </div>

      <div className="toolbar">
        <input
          placeholder="Search identity..."
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setOffset(0);
          }}
        />
        <select
          value={type}
          onChange={(event) => {
            setType(event.target.value);
            setOffset(0);
          }}
        >
          <option value="all">All types</option>
          <option value="UNKNOWN">Unknown</option>
          <option value="WATCHLIST">Watchlist</option>
          <option value="BREAK_IN">Break-in</option>
          <option value="FIRE">Fire / Smoke</option>
          <option value="FALL">Person Fallen</option>
          <option value="FIGHT">Possible Fight</option>
          <option value="RESTRICTED_ZONE">Restricted Zone</option>
          <option value="UNCERTAIN">Uncertain</option>
        </select>
        <span className="muted">{total} events</span>
      </div>

      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Time</th>
              <th>Identity</th>
              <th>Type</th>
              <th>Camera</th>
              <th>Track ID</th>
              <th>Confidence</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {alerts.map((alert) => (
              <tr
                key={alert.id}
                className="clickable-row"
                onClick={() => setSelected(alert)}
              >
                <td>{new Date(alert.created_at).toLocaleString()}</td>
                <td>{alert.identity}</td>
                <td>{alert.alert_type}</td>
                <td className="muted">{alert.camera_name || (alert.camera_id || "").slice(0, 8) || "—"}</td>
                <td className="muted">{alert.track_id || "NONE"}</td>
                <td>{Math.round((alert.confidence || 0) * 100)}%</td>
                <td>
                  {(alert.clip || snapshotUrl(alert)) && (
                    <button
                      className="btn btn-secondary btn-small"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelected(alert);
                      }}
                    >
                      {alert.clip && alert.clip_status === "ready" ? "▶ Play 10s" : "View"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {!alerts.length && (
              <tr>
                <td colSpan="7" className="muted">
                  No matching events.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <div className="actions" style={{ marginTop: 16 }}>
          <button
            className="btn btn-secondary btn-small"
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - 20))}
          >
            Previous
          </button>
          <button
            className="btn btn-secondary btn-small"
            disabled={offset + 20 >= total}
            onClick={() => setOffset(offset + 20)}
          >
            Next
          </button>
        </div>
      </div>

      {selected && (
        <div className="modal-backdrop" onClick={() => setSelected(null)}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="row" style={{ marginBottom: 12 }}>
              <div>
                <h3 style={{ margin: 0 }}>
                  {selected.alert_type} · {selected.identity}
                </h3>
                <div className="muted">
                  {new Date(selected.created_at).toLocaleString()} · Track:{" "}
                  {selected.track_id || "NONE"}
                </div>
              </div>
              <button className="btn btn-secondary btn-small" onClick={() => setSelected(null)}>
                Close
              </button>
            </div>
            {selected.clip && selected.clip_status === "ready" ? (
              <video
                src={`/alerts/clips/${selected.clip}`}
                poster={snapshotUrl(selected) || undefined}
                controls
                autoPlay
                playsInline
                style={{ width: "100%", borderRadius: 12, background: "#000", maxHeight: 420 }}
              />
            ) : (
              snapshotUrl(selected) && (
                <img
                  src={snapshotUrl(selected)}
                  alt="alert snapshot"
                  style={{ width: "100%", borderRadius: 12 }}
                />
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
}
