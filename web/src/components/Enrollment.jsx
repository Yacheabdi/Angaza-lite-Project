import { useEffect, useState } from "react";
import { api } from "../api.js";
export default function Enrollment() {
const [people, setPeople] = useState([]);
const [name, setName] = useState("");
const [watchlist, setWatchlist] = useState(false);
const [files, setFiles] = useState([]);
const [message, setMessage] = useState("");
const [error, setError] = useState("");
const [busy, setBusy] = useState(false);
const load = () => api("/api/enroll").then(setPeople).catch((err) => setError(err.message));
useEffect(() => { load(); }, []);
const submit = async (event) => {
event.preventDefault();
setBusy(true);
setError("");
setMessage("");
const form = new FormData();
form.append("name", name);
form.append("is_watchlist", String(watchlist));
files.forEach((file) => form.append("files", file));
try {
const result = await api("/api/enroll", { method: "POST", body: form });
setMessage(result.warning || `${result.name} enrolled with ${result.sample_count} samples`);
setName("");
setFiles([]);
load();
} catch (err) {
setError(err.message);
} finally {
setBusy(false);
}
};
const toggle = async (person) => {
await api(`/api/enroll/${person.id}/watchlist`, {
method: "PUT",
body: JSON.stringify({ watchlist: !person.watchlist })
});
load();
};
const remove = async (id) => {
if (!window.confirm("Delete this person and all their embeddings?")) return;
await api(`/api/enroll/${id}`, { method: "DELETE" });
load();
};
return (
<div>
<div className="page-head">
<div>
<h1>Face Enrollment</h1>
</div>
</div>
{error && <div className="error">{error}</div>}
{message && <div className="notice">{message}</div>}
<div className="grid grid-2">
<form className="card" onSubmit={submit}>
<h3>Add a person</h3>
<div className="field">
<label>Name</label>
<input value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Jane
Kamau" required />
</div>
<div className="field">
<label>Sample images (1–8)</label>
<input type="file" accept="image/*" multiple onChange={(event) =>
setFiles(Array.from(event.target.files || []))} required />
</div>
<label className="checkbox"><input type="checkbox" checked={watchlist} onChange={(event) =>
setWatchlist(event.target.checked)} /> Add to watchlist</label>
<button className="btn" type="submit" disabled={busy}>{busy ? "Uploading..." : "Enroll face"}</
button>
</form>
<div className="card">
<h3>Enrolled people ({people.length})</h3>
{!people.length && <p className="muted">No one enrolled yet.</p>}
{people.map((person) => (
<div className="row" key={person.id}>
<div>
<div>{person.name} {person.watchlist && <span className="role-pill">watchlist</span>}</
div>
<div className="muted">{person.embedding_count || 0} embeddings · {person.sample_count}
samples</div>
</div>
<div className="actions">
<button className="btn btn-secondary btn-small" onClick={() => toggle(person)}>Toggle
watchlist</button>
<button className="btn btn-danger btn-small" onClick={() => remove(person.id)}>Delete</
button>
</div>
</div>
))}
</div>
</div>
</div>
);
}