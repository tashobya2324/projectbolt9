-- The schema from docs/SRS.md Section 6.2. Plates exist only in `issues`;
-- aggregates never carry plates. Every derived table here can be rebuilt
-- from the raw files in R2.

CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('device', 'phone')),
  token_hash TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE issues (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL REFERENCES devices(id),
  plate TEXT NOT NULL,
  gate TEXT NOT NULL,
  party_size INTEGER,
  issued_at TEXT NOT NULL,
  returned_at TEXT,
  trip_token TEXT NOT NULL UNIQUE
);
CREATE INDEX idx_issues_device_id ON issues(device_id);

CREATE TABLE trips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL REFERENCES devices(id),
  issue_id INTEGER REFERENCES issues(id),
  file_key TEXT NOT NULL,
  checksum TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL CHECK (source IN ('device', 'phone')),
  points INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT NOT NULL,
  processed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_trips_device_id ON trips(device_id);
CREATE INDEX idx_trips_processed ON trips(processed);

CREATE TABLE cells (
  cell_id TEXT NOT NULL,
  day TEXT NOT NULL,
  vehicles INTEGER NOT NULL,
  dwell_s INTEGER NOT NULL,
  mean_speed REAL NOT NULL,
  PRIMARY KEY (cell_id, day)
);

CREATE TABLE clusters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  vehicles INTEGER NOT NULL,
  kind TEXT NOT NULL,
  day_from TEXT NOT NULL,
  day_to TEXT NOT NULL
);

CREATE TABLE slow_segments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  geom TEXT NOT NULL,
  vehicles INTEGER NOT NULL,
  median_speed REAL NOT NULL,
  typical_speed REAL NOT NULL
);

CREATE TABLE feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_token TEXT NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  rating INTEGER NOT NULL,
  text TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL
);
CREATE INDEX idx_feedback_trip_token ON feedback(trip_token);

CREATE TABLE pins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  issue_id INTEGER NOT NULL REFERENCES issues(id),
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  label TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE gate_counts (
  gate TEXT NOT NULL,
  day TEXT NOT NULL,
  issued INTEGER NOT NULL,
  returned INTEGER NOT NULL,
  PRIMARY KEY (gate, day)
);

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  pw_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('gate', 'operator', 'manager', 'admin')),
  gate TEXT
);
