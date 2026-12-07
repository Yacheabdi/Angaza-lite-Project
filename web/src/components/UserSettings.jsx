import { useEffect, useState } from "react";
import { api } from "../api.js";
const empty = { username: "", password: "", role: "guard", telegram_chat_id: "" };
export default function UserSettings() {
const [users, setUsers] = useState([]);
const [form, setForm] = useState(empty);
const [error, setError] = useState("");
const load = () => api("/api/users").then(setUsers).catch((error) => setError(error.message));
useEffect(() => { load(); }, []);
const submit = async (event) => {
event.preventDefault();
setError("");
try {
await api("/api/users", { method: "POST", body: JSON.stringify(form) });
setForm(empty);
load();
} catch (err) {
setError(err.message);
}
};
const changeRole = async (user, role) => {
await api(`/api/users/${user.id}`, { method: "PUT", body: JSON.stringify({ role }) });
load();
};
const remove = async (id) => {
if (!window.confirm("Delete this user?")) return;
try {
await api(`/api/users/${id}`, { method: "DELETE" });
load();
} catch (err) {
setError(err.message);
}
};
return (
<div>
<div className="page-head"><div><h1>User Management</h1><p>Roles: viewer &lt; guard &lt; manager
&lt; admin.</p></div></div>
{error && <div className="error">{error}</div>}
<div className="grid grid-2">
<form className="card" onSubmit={submit}>
<h3>Add user</h3>
<div className="field"><label>Username</label><input value={form.username} onChange={(event) =>
setForm({ ...form, username: event.target.value })} required /></div>
<div className="field"><label>Password</label><input type="password" value={form.password}
onChange={(event) => setForm({ ...form, password: event.target.value })} required minLength={6} /></div>
<div className="field"><label>Role</label><select value={form.role} onChange={(event) =>
setForm({ ...form, role: event.target.value })}>
<option value="viewer">viewer</option><option value="guard">guard</option><option
value="manager">manager</option><option value="admin">admin</option>
</select></div>
<div className="field"><label>Telegram chat id</label><input value={form.telegram_chat_id}
onChange={(event) => setForm({ ...form, telegram_chat_id: event.target.value })} /></div>
<button className="btn" type="submit">Create user</button>
</form>
<div className="card">
<h3>Users ({users.length})</h3>
<table>
<thead><tr><th>Username</th><th>Role</th><th></th></tr></thead>
<tbody>
{users.map((user) => (
<tr key={user.id}>
<td>{user.username}</td>
<td><select value={user.role} onChange={(event) => changeRole(user,
event.target.value)}>
<option value="viewer">viewer</option><option value="guard">guard</option><option
value="manager">manager</option><option value="admin">admin</option>
</select></td>
<td><button className="btn btn-danger btn-small" onClick={() => remove(user.id)}
>Delete</button></td>
</tr>
))}
</tbody>
</table>
</div>
</div>
</div>
);
}