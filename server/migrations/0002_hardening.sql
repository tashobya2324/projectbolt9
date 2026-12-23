-- Section 14 step 11 (hardening): a table to rate limit login attempts,
-- and an upload timestamp to rate limit trip uploads (server/src/index.ts).

CREATE TABLE login_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,
  attempted_at TEXT NOT NULL
);
CREATE INDEX idx_login_attempts_email ON login_attempts(email);

ALTER TABLE trips ADD COLUMN uploaded_at TEXT;
CREATE INDEX idx_trips_uploaded_at ON trips(device_id, uploaded_at);
