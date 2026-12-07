import { useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { useRealtime } from "../hooks/useRealtime.js";
import LiveView from "./LiveView.jsx";
import Enrollment from "./Enrollment.jsx";
import AlertFeed from "./AlertFeed.jsx";
import Analytics from "./Analytics.jsx";
import CameraSettings from "./CameraSettings.jsx";
import ZoneEditor from "./ZoneEditor.jsx";
import UserSettings from "./UserSettings.jsx";
import NotificationSettings from "./NotificationSettings.jsx";
import Timeline from "./Timeline.jsx";
import MarketHub from "./MarketHub.jsx";
const tabs = [
{ id: "live", label: "Live View", role: "viewer" },
{ id: "enroll", label: "Enroll Faces", role: "manager" },
{ id: "alerts", label: "Alert Feed", role: "viewer" },
{ id: "timeline", label: "Timeline", role: "viewer" },
{ id: "analytics", label: "Analytics", role: "manager" },
{ id: "cameras", label: "Cameras", role: "manager" },
{ id: "zones", label: "Zones", role: "guard" },
{ id: "users", label: "Users", role: "admin" },
{ id: "notifications", label: "Notifications", role: "manager" },
{ id: "market", label: "Campus Market", role: "viewer" }
];
export default function Dashboard() {
const { user, logout, can } = useAuth();
const realtime = useRealtime();
const [tab, setTab] = useState("live");
const pages = {
live: <LiveView detections={realtime.detections} connected={realtime.connected} />,
enroll: <Enrollment />,
alerts: <AlertFeed alerts={realtime.alerts} setAlerts={realtime.setAlerts}
connected={realtime.connected} />,
timeline: <Timeline />,
analytics: <Analytics />,
cameras: <CameraSettings />,
zones: <ZoneEditor />,
users: <UserSettings />,
notifications: <NotificationSettings />,
market: <MarketHub />
};
return (
<div className="app shell">
<aside className="sidebar">
<div className="brand">Angaza</div>
{tabs.filter((item) => can(item.role)).map((item) => (
<button key={item.id} className={`tab ${tab === item.id ? "active" : ""}`} onClick={() =>
setTab(item.id)}>
{item.label}
</button>
))}
<div className="sidebar-footer">Local processing · No cloud storage</div>
</aside>
<div className="main">
<header className="topbar">
<h2>{tabs.find((item) => item.id === tab)?.label}</h2>
<div className="user-chip">
<span><span className={`status-dot ${realtime.connected ? "" : "off"}`} /
>{realtime.connected ? "Live" : "Offline"}</span>
<span className="role-pill">{user?.role}</span>
<span>{user?.username}</span>
<button className="btn btn-secondary btn-small" onClick={logout}>Log out</button>
</div>
</header>
<main className="content">{pages[tab]}</main>
</div>
</div>
);
}