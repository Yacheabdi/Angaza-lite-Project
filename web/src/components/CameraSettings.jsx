import { useEffect, useState } from "react";
import { api } from "../api.js";

const empty = { name: "", source: "webcam:0", location: "", fps_limit: 20 };

export default function CameraSettings() {
  const [cameras, setCameras] = useState([]);
  const [form, setForm] = useState(empty);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState("");

  const load = () =>
    api("/api/cameras")
      .then(setCameras)
      .catch((error) => setError(error.message));

  useEffect(() => {
    load();
  }, []);

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    try {
      if (editing) {
        await api(`/api/cameras/${editing}`, { method: "PUT", body: JSON.stringify(form) });
      } else {
        await api("/api/cameras", { method: "POST", body: JSON.stringify(form) });
      }
      setForm(empty);
      setEditing(null);
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  const remove = async (id) => {
    if (!window.confirm("Delete this camera and its zones?")) return;
    await api(`/api/cameras/${id}`, { method: "DELETE" });
    load();
  };

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Camera Settings</h1>
          <p>
            Sources: <code>webcam:0</code>, <code>webcam:1</code>, or an http video URL.
          </p>
        </div>
      </div>

      {error && <div className="error">{error}</div>}

      <div className="grid grid-2">
        <form className="card" onSubmit={submit}>
          <h3>{editing ? "Edit camera" : "Add camera"}</h3>
          <div className="form-row">
            <div className="field">
              <label>Name</label>
              <input
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                required
              />
            </div>
            <div className="field">
              <label>Source</label>
              <input
                value={form.source}
                onChange={(event) => setForm({ ...form, source: event.target.value })}
                required
              />
            </div>
            <div className="field">
              <label>Location</label>
              <input
                value={form.location}
                onChange={(event) => setForm({ ...form, location: event.target.value })}
              />
            </div>
            <div className="field">
              <label>Sample fps (15–30 recommended)</label>
              <input
                type="number"
                min="1"
                max="30"
                value={form.fps_limit}
                onChange={(event) =>
                  setForm({ ...form, fps_limit: Number(event.target.value) })
                }
              />
            </div>
          </div>
          <div className="actions">
            <button className="btn" type="submit">
              {editing ? "Save changes" : "Add camera"}
            </button>
            {editing && (
              <button
                className="btn btn-secondary"
                type="button"
                onClick={() => {
                  setEditing(null);
                  setForm(empty);
                }}
              >
                Cancel
              </button>
            )}
          </div>
        </form>

        <div className="card">
          <h3>Configured cameras ({cameras.length})</h3>
          {!cameras.length && <p className="muted">No cameras configured.</p>}
          {cameras.map((camera) => (
            <div className="row" key={camera.id}>
              <div>
                <div>
                  {camera.name} <span className="muted">· {camera.source}</span>
                </div>
                <div className="muted">
                  {camera.location || "No location"} · {camera.zone_count} zones ·{" "}
                  {camera.fps_limit} fps
                </div>
              </div>
              <div className="actions">
                <button
                  className="btn btn-secondary btn-small"
                  onClick={() => {
                    setEditing(camera.id);
                    setForm({
                      name: camera.name,
                      source: camera.source,
                      location: camera.location,
                      fps_limit: camera.fps_limit,
                    });
                  }}
                >
                  Edit
                </button>
                <button
                  className="btn btn-danger btn-small"
                  onClick={() => remove(camera.id)}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
