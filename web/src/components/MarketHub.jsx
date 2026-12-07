import { useEffect, useState } from "react";
import { api } from "../api.js";
const empty = { title: "", description: "", price: 0, category: "books", seller: "", contact: "", image:
"" };
export default function MarketHub() {
const [listings, setListings] = useState([]);
const [categories, setCategories] = useState([]);
const [search, setSearch] = useState("");
const [category, setCategory] = useState("all");
const [form, setForm] = useState(empty);
const [showForm, setShowForm] = useState(false);
const [error, setError] = useState("");
const load = () => {
const params = new URLSearchParams({ search, category });
api(`/api/market?${params}`).then((result) => {
setListings(result.listings);
setCategories(result.categories);
}).catch((error) => setError(error.message));
};
useEffect(() => { load(); }, [search, category]);
const submit = async (event) => {
event.preventDefault();
setError("");
try {
await api("/api/market", { method: "POST", body: JSON.stringify(form) });
setForm(empty);
setShowForm(false);
load();
} catch (err) {
setError(err.message);
}
};
const remove = async (id) => {
await api(`/api/market/${id}`, { method: "DELETE" });
load();
};
return (
<div>
<div className="page-head">
<div><h1>Campus Market</h1><p>A small listings module kept from the original Angaza project.</
p></div>
<button className="btn" onClick={() => setShowForm(!showForm)}>{showForm ? "Close form" : "Post alisting"}</button>
</div>
{error && <div className="error">{error}</div>}
{showForm && (
<form className="card" onSubmit={submit} style={{ marginBottom: 16 }}>
<div className="form-row">
<div className="field"><label>Title</label><input value={form.title} onChange={(event) =>
setForm({ ...form, title: event.target.value })} required /></div>
<div className="field"><label>Category</label><input value={form.category} onChange={(event)=> setForm({ ...form, category: event.target.value })} /></div>
<div className="field"><label>Price</label><input type="number" min="0" step="0.01"
value={form.price} onChange={(event) => setForm({ ...form, price: Number(event.target.value) })} /></div>
<div className="field"><label>Seller</label><input value={form.seller} onChange={(event) =>
setForm({ ...form, seller: event.target.value })} required /></div>
<div className="field"><label>Contact</label><input value={form.contact} onChange={(event) =>
setForm({ ...form, contact: event.target.value })} /></div>
<div className="field"><label>Image URL</label><input value={form.image} onChange={(event) =>
setForm({ ...form, image: event.target.value })} /></div>
</div>
<div className="field"><label>Description</label><textarea rows="3" value={form.description}
onChange={(event) => setForm({ ...form, description: event.target.value })} /></div>
<button className="btn" type="submit">Publish listing</button>
</form>
)}
<div className="toolbar">
<input placeholder="Search listings..." value={search} onChange={(event) =>
setSearch(event.target.value)} />
<select value={category} onChange={(event) => setCategory(event.target.value)}>
<option value="all">All categories</option>
{categories.map((item) => <option key={item} value={item}>{item}</option>)}
</select>
</div>
<div className="grid grid-3">
{listings.map((listing) => (
<div className="card" key={listing.id}>
{listing.image && <img src={listing.image} alt="" style={{ width: "100%", height: 140,
objectFit: "cover", borderRadius: 10 }} />}
<h3>{listing.title}</h3>
<div className="muted">{listing.category} · {listing.seller}</div>
<p>{listing.description}</p>
<div className="row">
<strong>{Number(listing.price).toFixed(2)}</strong>
<button className="btn btn-danger btn-small" onClick={() => remove(listing.id)}>Delete</
button>
</div>
</div>
))}
{!listings.length && <div className="card"><p className="muted">No listings yet.</p></div>}
</div>
</div>
);
}