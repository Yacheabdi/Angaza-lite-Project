import { useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
export default function Login() {
const { login } = useAuth();
const [username, setUsername] = useState("");
const [password, setPassword] = useState("");
const [error, setError] = useState("");
const [busy, setBusy] = useState(false);
const submit = async (event) => {
event.preventDefault();
setError("");
setBusy(true);
try {
await login(username, password);
} catch (err) {
setError(err.message);
} finally {
setBusy(false);
}
};
return (
<div className="auth-page">
<form className="auth-card" onSubmit={submit}>
<h1>Welcome back</h1>
<p className="subtitle">Sign in to your local Angaza dashboard.</p>
{error && <div className="error">{error}</div>}
<div className="field">
<label>Username</label>
<input value={username} onChange={(event) => setUsername(event.target.value)}
autoComplete="username" required />
</div>
<div className="field">
<label>Password</label>
<input type="password" value={password} onChange={(event) => setPassword(event.target.value)}
autoComplete="current-password" required />
</div>
<button className="btn" type="submit" disabled={busy}>{busy ? "Signing in..." : "Sign in"}</
button>
</form>
</div>
);
}