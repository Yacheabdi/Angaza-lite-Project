const colors = {
KNOWN: "#22c55e",
UNCERTAIN: "#f59e0b",
UNKNOWN: "#ef4444",
WATCHLIST: "#a855f7"
};
export default function DetectionOverlay({ payload }) {
const tracks = payload?.tracks || [];
const width = payload?.frame_width || 640;
const height = payload?.frame_height || 480;
return (
<svg className="overlay" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet">
{tracks.map((track) => {
const [x1, y1, x2, y2] = track.box || [0, 0, 0, 0];
const color = colors[track.identity?.watchlist ? "WATCHLIST" : track.identity?.label] ||
"#ef4444";
return (
<g key={track.id}>
<rect x={x1} y={y1} width={x2 - x1} height={y2 - y1} fill="none" stroke={color}
strokeWidth="3" />
<rect x={x1} y={Math.max(0, y1 - 22)} width="150" height="22" fill={color} opacity="0.9" />
<text x={x1 + 5} y={Math.max(16, y1 - 6)} fill="#ffffff" fontSize="15"
fontFamily="monospace">
{(track.identity?.label || "UNKNOWN")} {Math.round((track.identity?.score || 0) * 100)}%
</text>
</g>
);
})}
</svg>
);
}