import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const target = env.VITE_API_TARGET || "http://localhost:3000";
  const proxy = {
    "/api": target,
    "/static": target,
    "/media": target,
    "/alerts/clips": target,
    "/socket.io": { target, ws: true },
  };
  return {
    server: { port: 5173, proxy },
    preview: { proxy },
  };
});
