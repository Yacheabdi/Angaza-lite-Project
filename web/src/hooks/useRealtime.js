import { useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import { getToken } from "../api.js";

export function useRealtime() {
  const socketRef = useRef(null);
  const [connected, setConnected] = useState(false);
  const [detections, setDetections] = useState({});
  const [alerts, setAlerts] = useState([]);

  useEffect(() => {
    const socket = io(window.location.origin, {
      auth: { token: getToken() },
      transports: ["websocket", "polling"],
    });
    socketRef.current = socket;
    socket.on("connect", () => setConnected(true));
    socket.on("disconnect", () => setConnected(false));
    socket.on("detection", (payload) => {
      setDetections((current) => ({ ...current, [payload.camera_id]: payload }));
    });
    socket.on("alert", (alert) => {
      setAlerts((current) => [alert, ...current.filter((item) => item.id !== alert.id)].slice(0, 100));
    });
    socket.on("alert_updated", (updated) => {
      setAlerts((current) => {
        const exists = current.some((item) => item.id === updated.id);
        if (!exists) return [updated, ...current].slice(0, 100);
        return current.map((item) => (item.id === updated.id ? { ...item, ...updated } : item));
      });
    });
    return () => socket.disconnect();
  }, []);

  const value = useMemo(
    () => ({ connected, detections, alerts, setAlerts, socket: socketRef.current }),
    [connected, detections, alerts]
  );
  return value;
}
