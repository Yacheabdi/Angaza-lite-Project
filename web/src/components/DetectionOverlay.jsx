const colors = {
  KNOWN: "#22c55e",
  UNCERTAIN: "#f59e0b",
  UNKNOWN: "#ef4444",
  WATCHLIST: "#a855f7",
};

const zoneColors = {
  door: "#f59e0b",
  gate: "#22c55e",
  restricted: "#ef4444",
  general: "#3b82f6",
};

export default function DetectionOverlay({ payload }) {
  const tracks = payload?.tracks || [];
  const poses = payload?.poses || [];
  const zones = payload?.zones || [];
  const fire = payload?.fire;
  const width = payload?.frame_width || 640;
  const height = payload?.frame_height || 480;

  return (
    <svg className="overlay" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet">
      {zones.map((zone) => (
        <polygon
          key={zone.id}
          points={(zone.points || []).map((p) => `${p[0]},${p[1]}`).join(" ")}
          fill="none"
          stroke={zoneColors[zone.zone_type] || zoneColors.general}
          strokeWidth="1.5"
          strokeDasharray="6 4"
          opacity="0.7"
        />
      ))}

      {poses.map((pose, idx) => {
        const [px1, py1, px2, py2] = pose.box || [0, 0, 0, 0];
        const poseColor =
          pose.pose === "lying" ? "#ef4444" : pose.pose === "crouching" ? "#f59e0b" : "#38bdf8";
        return (
          <g key={`pose-${idx}`}>
            <rect
              x={px1}
              y={py1}
              width={Math.max(1, px2 - px1)}
              height={Math.max(1, py2 - py1)}
              fill="none"
              stroke={poseColor}
              strokeWidth="2"
              strokeDasharray="5 3"
            />
            <text x={px1 + 4} y={Math.max(14, py2 - 6)} fill={poseColor} fontSize="13" fontFamily="monospace">
              POSE: {pose.pose}
            </text>
          </g>
        );
      })}

      {fire?.detected && fire.box && (
        <g>
          <rect
            x={fire.box[0]}
            y={fire.box[1]}
            width={Math.max(1, fire.box[2] - fire.box[0])}
            height={Math.max(1, fire.box[3] - fire.box[1])}
            fill="rgba(239,68,68,0.18)"
            stroke="#ef4444"
            strokeWidth="3"
          />
          <text x={fire.box[0] + 4} y={Math.max(16, fire.box[1] - 6)} fill="#fecaca" fontSize="14" fontFamily="monospace">
            {(fire.type || "FIRE").toUpperCase()} {Math.round((fire.confidence || 0) * 100)}%
          </text>
        </g>
      )}

      {tracks.map((track) => {
        const [x1, y1, x2, y2] = track.box || [0, 0, 0, 0];
        const color =
          colors[track.identity?.watchlist ? "WATCHLIST" : track.identity?.label] || "#ef4444";
        const poseSuffix = track.pose ? ` · ${track.pose}` : "";
        return (
          <g key={track.id}>
            <rect x={x1} y={y1} width={x2 - x1} height={y2 - y1} fill="none" stroke={color} strokeWidth="3" />
            <rect x={x1} y={Math.max(0, y1 - 22)} width="205" height="22" fill={color} opacity="0.9" />
            <text x={x1 + 5} y={Math.max(16, y1 - 6)} fill="#ffffff" fontSize="14" fontFamily="monospace">
              {track.identity?.label || "UNKNOWN"} {Math.round((track.identity?.score || 0) * 100)}%
              {poseSuffix}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
