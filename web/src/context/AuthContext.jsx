import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { api, clearToken, getToken, setToken } from "../api.js";
const AuthContext = createContext(null);
const levels = { viewer: 0, guard: 1, manager: 2, admin: 3 };
export function AuthProvider({ children }) {
const [loading, setLoading] = useState(true);
const [startupError, setStartupError] = useState("");
const [retry, setRetry] = useState(0);
const [setup, setSetup] = useState(false);
const [user, setUser] = useState(null);
const [token, setAuthToken] = useState(getToken());
useEffect(() => {
let active = true;
setLoading(true);
setStartupError("");
(async () => {
try {
const status = await api("/api/auth/setup");
if (!active) return;
setSetup(status.setup);
if (status.setup && token) {
try {
const me = await api("/api/auth/me");
if (active) setUser(me);
} catch {
clearToken();
if (active) setAuthToken(null);
}
}
} catch (error) {
console.error("Startup check failed:", error.message);
if (active) setStartupError(`Cannot reach the server: ${error.message}`);
} finally {
if (active) setLoading(false);
}
})();
return () => { active = false; };
}, [retry]);
useEffect(() => {
const onUnauthorized = () => { setAuthToken(null); setUser(null); };
window.addEventListener("angaza:unauthorized", onUnauthorized);
return () => window.removeEventListener("angaza:unauthorized", onUnauthorized);
}, []);
const login = async (username, password) => {
const result = await api("/api/auth/login", {
method: "POST",
body: JSON.stringify({ username, password })
});
setToken(result.token);
setAuthToken(result.token);
setUser(result.user);
return result.user;
};
const setupAdmin = async (username, password) => {
const result = await api("/api/auth/setup", {
method: "POST",
body: JSON.stringify({ username, password })
});
setToken(result.token);
setAuthToken(result.token);
setUser(result.user);
setSetup(true);
return result.user;
};
const logout = () => {
clearToken();
setAuthToken(null);
setUser(null);
};
const retryStartup = () => setRetry((value) => value + 1);
const can = (role) => (levels[user?.role] ?? -1) >= (levels[role] ?? 99);
const value = useMemo(() => ({ loading, setup, startupError, retryStartup, user, token, login,
setupAdmin, logout, can }),
[loading, setup, startupError, user, token]);
return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export const useAuth = () => useContext(AuthContext);