import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";

const ZONE_COLORS = {
  door: { fill: "rgba(245, 158, 11, 0.22)", stroke: "#f59e0b" },
  gate: { fill: "rgba(34, 197, 94, 0.20)", stroke: "#22c55e" },
  restricted: { fill: "rgba(239, 68, 68, 0.22)", stroke: "#ef4444" },
  general: { fill: "rgba(37, 99, 235, 0.18)", stroke: "#3b82f6" },
};

export default function ZoneEditor() {
  const [cameras, setCameras] = useState([]);
  const [cameraId, setCameraId] = useState("");
  const [zones, setZones] = useState([]);
  const [points, setPoints] = useState([]);
  const [name, setName] = useState("");
  const [zoneType, setZoneType] = useState("door");
  const [scheduleStart, setScheduleStart] = useState("22:00");
  const [scheduleEnd, setScheduleEnd] = useState("06:00");
  const [error, setError] = useState("");
  const videoRef = useRef(null);

  useEffect(() => {
    api("/api/cameras")
      .then((rows) => {
        setCameras(rows);
        setCameraId((current) => current || rows[0]?.id || "");
      })
      .catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    if (!cameraId) return;
    api(`/api/zones/cameras/${cameraId}/zones`)
      .then(setZones)
      .catch((err) => setError(err.message));
  }, [cameraId]);

  const selectedCamera = cameras.find((c) => c.id === cameraId);

  // Show live camera feed directly under the zone drawing canvas
  useEffect(() => {
    let stream;
    let cancelled = false;
    const video = videoRef.current;
    if (!video || !selectedCamera) return undefined;

    const start = async () => {
      if (selectedCamera.source.startsWith("webcam:")) {
        const index = Number(selectedCamera.source.split(":")[1] || 0);
        const devices = await navigator.mediaDevices.enumerateDevices();
        const inputs = devices.filter((d) => d.kind === "videoinput");
        const constraints = inputs[index]
          ? { video: { deviceId: { exact: inputs[index].deviceId }, width: { ideal: 640 }, height: { ideal: 480 } } }
          : { video: { width: { ideal: 640 }, height: { ideal: 480 } } };
        const media = await navigator.mediaDevices.getUserMedia(constraints);
        if (cancelled) {
          media.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = media;
        video.srcObject = stream;
      } else if (selectedCamera.source.startsWith("http")) {
        video.srcObject = null;
        video.src = selectedCamera.source;
      }
    };
    start().catch(() => {});

    return () => {
      cancelled = true;
      if (stream) stream.getTracks().forEach((t) => t.stop());
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [selectedCamera?.id, selectedCamera?.source]);

  const applyPreset = (presetName, presetType) => {
    setName(presetName);
    setZoneType(presetType);
    if (presetType === "restricted") {
      setScheduleStart("22:00");
      setScheduleEnd("06:00");
    }
  };

  const addPoint = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    setPoints((current) => [...current, [Number(x.toFixed(4)), Number(y.toFixed(4))]]);
  };

  const save = async () => {
    setError("");
    try {
      const payload = {
        name: name || `${zoneType.toUpperCase()} Zone`,
        zone_type: zoneType,
        points,
        schedule:
          zoneType === "restricted" ? { start: scheduleStart, end: scheduleEnd } : null,
      };
      await api(`/api/zones/cameras/${cameraId}/zones`, {
        method: "POST",
        body: JSON.stringify(payload),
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
        <div>
          <h1>Zone Editor</h1>
          <p>
            Draw Gate, Door, or Restricted (10pm-6am) zones directly on the camera view. Zones are saved in SQLite &amp; JSON.
          </p>
        </div>
      </div>

      {error && <div className="error">{error}</div>}

      <div className="toolbar">
        <select
          value={cameraId}
          onChange={(event) => {
            setCameraId(event.target.value);
            setPoints([]);
          }}
        >
          {cameras.map((camera) => (
            <option key={camera.id} value={camera.id}>
              {camera.name}
            </option>
          ))}
        </select>
        <input
          placeholder="Zone name (e.g. Door, Gate)"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <select value={zoneType} onChange={(e) => setZoneType(e.target.value)}>
          <option value="door">Door (Break-in monitoring)</option>
          <option value="gate">Gate</option>
          <option value="restricted">Restricted (Scheduled)</option>
          <option value="general">General Alert ROI</option>
        </select>
        {zoneType === "restricted" && (
          <>
            <input
              type="time"
              value={scheduleStart}
              onChange={(e) => setScheduleStart(e.target.value)}
              title="Restricted start time"
            />
            <span className="muted">to</span>
            <input
              type="time"
              value={scheduleEnd}
              onChange={(e) => setScheduleEnd(e.target.value)}
              title="Restricted end time"
            />
          </>
        )}
      </div>

      <div className="actions" style={{ marginBottom: 12 }}>
        <button
          type="button"
          className="btn btn-secondary btn-small"
          onClick={() => applyPreset("Gate", "gate")}
        >
          Preset: Gate
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-small"
          onClick={() => applyPreset("Door", "door")}
        >
          Preset: Door
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-small"
          onClick={() => applyPreset("Restricted 10pm-6am", "restricted")}
        >
          Preset: Restricted 10pm-6am
        </button>
      </div>

      <div className="grid grid-2">
        <div>
          <div className="video-card" style={{ cursor: "crosshair" }}>
            <video ref={videoRef} autoPlay playsInline muted />
            <svg
              className="zone-svg-overlay"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              onClick={addPoint}
            >
              {zones.map((zone) => {
                const style = ZONE_COLORS[zone.zone_type] || ZONE_COLORS.general;
                const cx =
                  zone.points.reduce((acc, p) => acc + p[0], 0) /
                  Math.max(1, zone.points.length);
                const cy =
                  zone.points.reduce((acc, p) => acc + p[1], 0) /
                  Math.max(1, zone.points.length);
                return (
                  <g key={zone.id}>
                    <polygon
                      points={zone.points.map((p) => `${p[0] * 100},${p[1] * 100}`).join(" ")}
                      fill={style.fill}
                      stroke={style.stroke}
                      strokeWidth="0.6"
                    />
                    <text
                      x={cx * 100}
                      y={cy * 100}
                      fill="#f8fafc"
                      fontSize="3.2"
                      textAnchor="middle"
                    >
                      {zone.name}
                    </text>
                  </g>
                );
              })}
              {points.length > 2 && (
                <polygon
                  points={polygon}
                  fill="rgba(168,85,247,.25)"
                  stroke="#a855f7"
                  strokeWidth="0.7"
                />
              )}
              {points.map((point, index) => (
                <circle
                  key={index}
                  cx={point[0] * 100}
                  cy={point[1] * 100}
                  r="1.4"
                  fill="#f8fafc"
                />
              ))}
            </svg>
          </div>
          <div className="actions" style={{ marginTop: 12 }}>
            <button className="btn" onClick={save} disabled={!cameraId || points.length < 3}>
              Save zone ({points.length} pts)
            </button>
            <button className="btn btn-secondary" onClick={() => setPoints([])}>
              Clear points
            </button>
          </div>
        </div>

        <div className="card">
          <h3>Zones for this camera ({zones.length})</h3>
          {!zones.length && (
            <p className="muted">
              No zones yet. Click at least 3 points on the camera view to create Door, Gate, or Restricted zones.
            </p>
          )}
          {zones.map((zone) => (
            <div className="row" key={zone.id}>
              <div>
                <div>
                  {zone.name}{" "}
                  <span className="role-pill">{zone.zone_type || "general"}</span>
                </div>
                <div className="muted">
                  {zone.points.length} points
                  {zone.schedule?.start
                    ? ` · Active ${zone.schedule.start}–${zone.schedule.end}`
                    : ""}
                </div>
              </div>
              <button className="btn btn-danger btn-small" onClick={() => remove(zone.id)}>
                Delete
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
