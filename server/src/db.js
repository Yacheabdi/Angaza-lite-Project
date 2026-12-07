import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");

export const projectRoot = root;
export const dataDir = process.env.ANGAZA_DATA_DIR || path.join(root, "data");
export const cropDir = path.join(dataDir, "crops");
// Requirement: save 10-sec alert MP4 clips & JPG snapshots in /alerts/clips/
export const clipsDir = process.env.ANGAZA_CLIPS_DIR || path.join(root, "alerts", "clips");

fs.mkdirSync(cropDir, { recursive: true });
fs.mkdirSync(clipsDir, { recursive: true });

export const db = new Database(path.join(dataDir, "angaza.db"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'guard',
  telegram_chat_id TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cameras (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  source TEXT NOT NULL,
  location TEXT,
  fps_limit INTEGER NOT NULL DEFAULT 20,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS zones (
  id TEXT PRIMARY KEY,
  camera_id TEXT NOT NULL,
  name TEXT NOT NULL,
  points TEXT NOT NULL,
  zone_type TEXT NOT NULL DEFAULT 'general',
  schedule TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (camera_id) REFERENCES cameras(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS people (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  watchlist INTEGER NOT NULL DEFAULT 0,
  sample_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_seen TEXT
);
CREATE TABLE IF NOT EXISTS embeddings (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  vector TEXT NOT NULL,
  source TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (person_id) REFERENCES people(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY,
  camera_id TEXT,
  person_id TEXT,
  track_id TEXT,
  identity TEXT NOT NULL,
  alert_type TEXT NOT NULL,
  confidence REAL NOT NULL,
  box TEXT NOT NULL,
  crop TEXT,
  snapshot TEXT,
  clip TEXT,
  clip_status TEXT NOT NULL DEFAULT 'none',
  details TEXT,
  acknowledged INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS listings (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  price REAL NOT NULL DEFAULT 0,
  category TEXT NOT NULL DEFAULT 'general',
  seller TEXT NOT NULL,
  contact TEXT,
  image TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_alerts_created ON alerts(created_at);
CREATE INDEX IF NOT EXISTS idx_zones_camera ON zones(camera_id);
CREATE INDEX IF NOT EXISTS idx_embeddings_person ON embeddings(person_id);
`);

// Safe incremental column migrations for existing databases
function ensureColumn(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name);
  if (!cols.includes(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumn("zones", "zone_type", "TEXT NOT NULL DEFAULT 'general'");
ensureColumn("zones", "schedule", "TEXT");
ensureColumn("alerts", "track_id", "TEXT");
ensureColumn("alerts", "snapshot", "TEXT");
ensureColumn("alerts", "clip", "TEXT");
ensureColumn("alerts", "clip_status", "TEXT NOT NULL DEFAULT 'none'");
ensureColumn("alerts", "details", "TEXT");

export const now = () => new Date().toISOString();

export const parseJson = (value, fallback = null) => {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
};

export const getSetting = (key, fallback = null) => {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
  return row ? parseJson(row.value, fallback) : fallback;
};

export const setSetting = (key, value) => {
  db.prepare(`
    INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(key, JSON.stringify(value), now());
};
