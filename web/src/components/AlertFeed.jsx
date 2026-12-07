import { useEffect, useState } from "react";
import { api } from "../api.js";

const snapshotUrl = (alert) => {
  if (alert.snapshot) return `/alerts/clips/${alert.snapshot}`;
  if (alert.crop) return `/static/${alert.crop}`;
  return null;
};

export default function AlertFeed({ alerts, setAlerts, connected }) {
  const [filter, setFilter] = useState("all");
  const [selectedId, setSelectedId] = useState(null);

  useEffect(() => {
    api("/api/alerts?limit=60")
      .then((result) => setAlerts(result.alerts))
      .catch(() => {});
  }, [setAlerts]);

  const visible = alerts.filter((alert) => filter === "all" || alert.alert_type === filter);
  const selected = alerts.find((a) => a.id === selectedId) || null;

  const acknowledge = async (event, id) => {
    event.stopPropagation();
    await api(`/api/alerts/${id}/ack`, { method: "POST" });
    setAlerts((current) =>
      current.map((alert) => (alert.id === id ? { ...alert, acknowledged: 1 } : alert))
    );
  };

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Live Alert Feed</h1>
          <p>Click any alert to play its 10-second video clip (5s before + 5s after).</p>
        </div>
        <select value={filter} onChange={(event) => setFilter(event.target.value)}>
          <option value="all">All alerts</option>
          <option value="UNKNOWN">Unknown</option>
          <option value="WATCHLIST">Watchlist</option>
          <option value="BREAK_IN">Break-in</option>
          <option value="FIRE">Fire / Smoke</option>
          <option value="FALL">Person Fallen</option>
          <option value="FIGHT">Possible Fight</option>
          <option value="RESTRICTED_ZONE">Restricted Zone</option>
          <option value="UNCERTAIN">Uncertain</option>
        </select>
      </div>

      <div className="card alert-feed">
        {!visible.length && (
          <p className="muted">No alerts yet. Trigger an alert or action rule on Live View.</p>
        )}
        {visible.map((alert) => {
          const thumb = snapshotUrl(alert);
          return (
            <div
              className="alert-item clickable"
              key={alert.id}
              onClick={() => setSelectedId(alert.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === "Enter" && setSelectedId(alert.id)}
            >
              {thumb && <img src={thumb} alt="alert snapshot" />}
              <div className="alert-meta">
                <div className="alert-title">
                  {alert.alert_type} · {alert.identity}{" "}
                  <span className={`clip-pill ${alert.clip_status === "ready" ? "ready" : ""}`}>
                    {alert.clip_status === "ready"
                      ? "▶ 10s Clip Ready"
                      : alert.clip_status === "recording"
                        ? "● Recording 10s..."
                        : "Snapshot"}
                  </span>
                </div>
                <div className="alert-time">
                  {new Date(alert.created_at).toLocaleString()} ·{" "}
                  {alert.camera_name || alert.camera_id} · Track: {alert.track_id || "NONE"}
                </div>
                <div className="muted">
                  Confidence {Math.round((alert.confidence || 0) * 100)}%
                </div>
              </div>
              {!alert.acknowledged && (
                <button
                  className="btn btn-secondary btn-small"
                  onClick={(e) => acknowledge(e, alert.id)}
                >
                  Ack
                </button>
              )}
            </div>
          );
        })}
      </div>

      {selected && (
        <div className="modal-backdrop" onClick={() => setSelectedId(null)}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="row" style={{ marginBottom: 12 }}>
              <div>
                <h3 style={{ margin: 0 }}>
                  {selected.alert_type} · {selected.identity}
                </h3>
                <div className="muted">
                  {new Date(selected.created_at).toLocaleString()} · Camera:{" "}
                  {selected.camera_name || selected.camera_id} · Track:{" "}
                  {selected.track_id || "NONE"} · Confidence:{" "}
                  {Math.round((selected.confidence || 0) * 100)}%
                </div>
              </div>
              <button className="btn btn-secondary btn-small" onClick={() => setSelectedId(null)}>
                Close
              </button>
            </div>

            {selected.clip && selected.clip_status === "ready" ? (
              <video
                key={selected.clip}
                src={`/alerts/clips/${selected.clip}`}
                poster={snapshotUrl(selected) || undefined}
                controls
                autoPlay
                playsInline
                style={{ width: "100%", borderRadius: 12, background: "#000", maxHeight: 420 }}
              />
            ) : (
              <div>
                {selected.clip_status === "recording" && (
                  <div className="notice">
                    Recording 5s post-alert frames for 10s video clip... Playback will start automatically once ready.
                  </div>
                )}
                {snapshotUrl(selected) && (
                  <img
                    src={snapshotUrl(selected)}
                    alt="alert snapshot"
                    style={{ width: "100%", borderRadius: 12 }}
                  />
                )}
              </div>
            )}

            <div className="actions" style={{ marginTop: 12 }}>
              {selected.clip && selected.clip_status === "ready" && (
                <a
                  className="btn btn-secondary btn-small"
                  href={`/alerts/clips/${selected.clip}`}
                  download={selected.clip}
                >
                  Download MP4
                </a>
              )}
              {snapshotUrl(selected) && (
                <a
                  className="btn btn-secondary btn-small"
                  href={snapshotUrl(selected)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open Snapshot JPG
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {!connected && (
        <p className="muted" style={{ marginTop: 12 }}>
          Realtime link is offline — reconnect the Node server.
        </p>
      )}
    </div>
  );
}
