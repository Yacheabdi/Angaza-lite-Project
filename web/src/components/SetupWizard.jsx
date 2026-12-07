import { useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
export default function SetupWizard() {
const { setupAdmin } = useAuth();
const [username, setUsername] = useState("admin");
const [password, setPassword] = useState("");
const [confirm, setConfirm] = useState("");
const [error, setError] = useState("");
const [busy, setBusy] = useState(false);
const submit = async (event) => {
event.preventDefault();
if (password !== confirm) return setError("Passwords do not match");
setError("");
setBusy(true);
try {
await setupAdmin(username, password);
} catch (err) {
setError(err.message);
} finally {
setBusy(false);
}
};
return (
<div className="auth-page">
<form className="auth-card" onSubmit={submit}>
<h1>Set up Angaza</h1>
<p className="subtitle">Step 1 of 1 — create the first administrator. All data stays on this
machine.</p>
{error && <div className="error">{error}</div>}
<div className="field">
<label>Administrator username</label>
<input value={username} onChange={(event) => setUsername(event.target.value)} required />
</div>
<div className="field">
<label>Password (at least 6 characters)</label>
<input type="password" value={password} onChange={(event) => setPassword(event.target.value)}
required minLength={6} />
</div>
<div className="field">
<label>Confirm password</label>
<input type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)}
required />
</div>
<button className="btn" type="submit" disabled={busy}>{busy ? "Creating account..." : "Finishsetup"}</button>
<p className="muted" style={{ marginTop: 16 }}>Next: add a camera in Settings, then open Live
View.</p>
</form>
</div>
);
}