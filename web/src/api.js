const TOKEN_KEY = "angaza_token";
export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (token) => localStorage.setItem(TOKEN_KEY, token);
export const clearToken = () => localStorage.removeItem(TOKEN_KEY);
const unauthorized = () => {
clearToken();
if (typeof window !== "undefined") window.dispatchEvent(new Event("angaza:unauthorized"));
};
async function parse(response) {
const contentType = response.headers.get("content-type") || "";
const body = contentType.includes("application/json") ? await response.json() : await response.text();
if (!response.ok) {
if (response.status === 401) unauthorized();
const message = body && typeof body === "object" ? body.error || body.message : body;
throw new Error(message || `Request failed (${response.status})`);
}
return body;
}
export async function api(path, options = {}) {
const headers = new Headers(options.headers || {});
const token = getToken();
if (token) headers.set("Authorization", `Bearer ${token}`);
if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
headers.set("Content-Type", "application/json");
}
const response = await fetch(path, { ...options, headers });
return parse(response);
}
export const apiText = async (path, options = {}) => {
const headers = new Headers(options.headers || {});
const token = getToken();
if (token) headers.set("Authorization", `Bearer ${token}`);
const response = await fetch(path, { ...options, headers });
if (!response.ok) {
if (response.status === 401) unauthorized();
throw new Error(await response.text());
}
return response.text();
};