// Phone stand in (docs/SRS.md Section 8A). Uses the same shared logic as
// the firmware (Section 8A.6) for the logging rule, gate geofence test and
// state machine, so both pass the same vectors in sim/vectors/.
import { shouldLog, geofenceMatch, nextState } from "../shared/tripLogic.js";

const SETTINGS_KEY = "bolt_phone_settings";
const DB_NAME = "bolt-phone-db";
const STORE_NAME = "trips";
const HEADER = "utc,lat,lon,speed_mps,course,hdop,sats,batt_v";
const BATCH_PERSIST_MS = 30_000;

// ---- settings ----

function loadSettings() {
  try {
    return { deviceId: "", token: "", serverUrl: "", geofences: [], ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") };
  } catch {
    return { deviceId: "", token: "", serverUrl: "", geofences: [] };
  }
}

function saveSettings(settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

let settings = loadSettings();

// ---- IndexedDB: one record per trip, points held as an array, overwritten
// every BATCH_PERSIST_MS so a reload loses at most that much (Section 8A.7).

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME, { keyPath: "id", autoIncrement: true });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function putTrip(trip) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const request = tx.objectStore(STORE_NAME).put(trip);
    request.onsuccess = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
  });
}

async function getAllTrips() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const request = tx.objectStore(STORE_NAME).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// ---- CSV formatting (Section 6.1 / 8A.3). Only lat, lon and speed_mps
// need a fixed decimal count; the validator accepts any numeric course,
// hdop and batt_v.

function formatRow(point) {
  const course = point.course === null || point.course === undefined ? "" : point.course.toFixed(1);
  return [
    point.utc,
    point.lat.toFixed(6),
    point.lon.toFixed(6),
    point.speedMps.toFixed(1),
    course,
    point.hdop.toFixed(1),
    "",
    "",
  ].join(",");
}

function buildCsv(points) {
  return [HEADER, ...points.map(formatRow)].join("\n") + "\n";
}

async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function isoNoMillis(date) {
  return date.toISOString().replace(/\.\d+Z$/, "Z");
}

// ---- DOM ----

const statusLed = document.getElementById("status-led");
const statusText = document.getElementById("status-text");
const statusAccuracy = document.getElementById("status-accuracy");
const statusPoints = document.getElementById("status-points");
const statusLength = document.getElementById("status-length");
const statusUnsynced = document.getElementById("status-unsynced");
const statusUpload = document.getElementById("status-upload");
const wakeLockWarning = document.getElementById("wake-lock-warning");

const startButton = document.getElementById("start-button");
const stopButton = document.getElementById("stop-button");
const gateButton = document.getElementById("gate-button");
const gateHint = document.getElementById("gate-hint");
const recordError = document.getElementById("record-error");

const settingsForm = document.getElementById("settings-form");
const settingsSaved = document.getElementById("settings-saved");

const replayFile = document.getElementById("replay-file");
const replaySpeed = document.getElementById("replay-speed");
const replayButton = document.getElementById("replay-button");
const replayError = document.getElementById("replay-error");

const tripsList = document.getElementById("trips-list");
const noTripsMessage = document.getElementById("no-trips-message");

function showError(el, message) {
  if (!message) {
    el.classList.add("hidden");
    return;
  }
  el.textContent = message;
  el.classList.remove("hidden");
}

function setLed(state) {
  statusLed.className = `led led-${state.toLowerCase().replace("_", "-")}`;
}

// ---- recording state ----

let watchId = null;
let wakeLock = null;
let state = "BOOT";
let currentTrip = null; // { id, startedAt, endedAt, points: [], synced, checksum }
let lastLogged = null; // { utc, lat, lon } of the last logged point
let lastRawFix = null; // for deriving speed when coords.speed is null
let persistTimer = null;
let nearGateSince = null;

function totalDistanceM(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const dLat = b.lat - a.lat;
    const dLon = b.lon - a.lon;
    // Small-angle planar approximation is fine for a status readout.
    total += Math.sqrt((dLat * 111_320) ** 2 + (dLon * 111_320 * Math.cos((a.lat * Math.PI) / 180)) ** 2);
  }
  return total;
}

function renderStatus() {
  const points = currentTrip?.points ?? [];
  statusPoints.textContent = String(points.length);
  statusLength.textContent = `${Math.round(totalDistanceM(points))} m`;
}

async function refreshUnsyncedList() {
  const trips = (await getAllTrips()).filter((t) => !t.synced && t.endedAt);
  statusUnsynced.textContent = String(trips.length);
  noTripsMessage.classList.toggle("hidden", trips.length > 0);
  tripsList.innerHTML = "";
  for (const trip of trips) {
    const li = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = `${trip.startedAt} (${trip.points.length} pts)`;
    const button = document.createElement("button");
    button.className = "secondary";
    button.textContent = "Upload now";
    button.style.width = "auto";
    button.style.marginTop = "0";
    button.addEventListener("click", () => uploadTrip(trip));
    li.append(label, button);
    tripsList.appendChild(li);
  }
}

async function requestWakeLock() {
  try {
    wakeLock = await navigator.wakeLock?.request("screen");
    wakeLockWarning.classList.add("hidden");
    wakeLock?.addEventListener("release", () => {
      wakeLock = null;
    });
  } catch {
    wakeLock = null;
    wakeLockWarning.classList.remove("hidden");
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && watchId !== null && !wakeLock) {
    requestWakeLock();
  }
});

function handlePosition(position) {
  const coords = position.coords;
  const utc = isoNoMillis(new Date(position.timestamp));

  let speedMps = coords.speed;
  if (speedMps === null && lastRawFix) {
    const dtS = (new Date(utc) - new Date(lastRawFix.utc)) / 1000;
    if (dtS > 0) {
      const d = Math.sqrt(
        ((coords.latitude - lastRawFix.lat) * 111_320) ** 2 +
          ((coords.longitude - lastRawFix.lon) * 111_320 * Math.cos((coords.latitude * Math.PI) / 180)) ** 2
      );
      speedMps = d / dtS;
    }
  }
  speedMps = speedMps ?? 0;

  statusAccuracy.textContent = `${Math.round(coords.accuracy)} m`;

  const candidate = { utc, lat: coords.latitude, lon: coords.longitude, speedMps };
  lastRawFix = { utc, lat: coords.latitude, lon: coords.longitude };

  if (shouldLog(lastLogged, { utc, lat: coords.latitude, lon: coords.longitude, speed_mps: speedMps })) {
    lastLogged = { utc, lat: coords.latitude, lon: coords.longitude };
    currentTrip.points.push({
      utc,
      lat: coords.latitude,
      lon: coords.longitude,
      speedMps,
      course: speedMps > 0.5 && typeof coords.heading === "number" && !Number.isNaN(coords.heading) ? coords.heading : null,
      hdop: coords.accuracy / 5,
    });
    renderStatus();
  }

  stepStateMachine(candidate, speedMps);
}

function stepStateMachine(fix, speedMps) {
  if (state === "ACQUIRE") {
    state = nextState(state, { has_valid_fix: true });
  } else if (state === "LOGGING") {
    const gate = geofenceMatch(fix.lat, fix.lon, settings.geofences || []);
    const next = nextState(state, { inside_gate_geofence: gate !== null, speed_kmh: speedMps * 3.6 });
    if (next === "NEAR_GATE") {
      nearGateSince = Date.now();
      gateHint.classList.remove("hidden");
      gateButton.classList.remove("hidden");
    }
    state = next;
  } else if (state === "NEAR_GATE") {
    const minutesInState = (Date.now() - nearGateSince) / 60_000;
    const next = nextState(state, { wifi_found: navigator.onLine, minutes_in_state: minutesInState });
    if (next === "LOGGING") {
      gateHint.classList.add("hidden");
      gateButton.classList.add("hidden");
    } else if (next === "SYNC") {
      startSync();
    }
    state = next;
  }
  setLed(state);
}

async function startSync() {
  setLed("SYNC");
  statusText.textContent = "Syncing";
  await endCurrentTripFile();
  await syncAllPending();
  gateHint.classList.add("hidden");
  gateButton.classList.add("hidden");
  state = nextState("SYNC", { sync_complete: true });
  setLed(state);
  statusText.textContent = "Recording";
}

async function endCurrentTripFile() {
  if (!currentTrip || currentTrip.endedAt) return;
  currentTrip.endedAt = isoNoMillis(new Date());
  await putTrip(currentTrip);
  await refreshUnsyncedList();
}

async function syncAllPending() {
  const trips = (await getAllTrips()).filter((t) => !t.synced && t.endedAt && t.points.length > 0);
  for (const trip of trips) {
    await uploadTrip(trip);
  }
}

async function uploadTrip(trip) {
  if (!settings.deviceId || !settings.token || !settings.serverUrl) {
    showError(recordError, "Set device ID, token and server URL in Settings before syncing.");
    return;
  }
  const csv = buildCsv(trip.points);
  const localChecksum = await sha256Hex(csv);
  const filename = `D${settings.deviceId}_${trip.startedAt.replace(/[-:]/g, "")}.csv`;

  try {
    const response = await fetch(`${settings.serverUrl}/api/trips`, {
      method: "POST",
      headers: { authorization: `Bearer ${settings.token}`, "content-type": "text/csv" },
      body: csv,
    });
    const body = await response.json().catch(() => null);

    if (response.ok || response.status === 409) {
      if (body?.checksum !== localChecksum) {
        statusUpload.textContent = `Checksum mismatch for ${filename}, kept on phone`;
        return;
      }
      // Matching acknowledgement: safe to drop the points, Section 8A.2.
      trip.synced = true;
      trip.checksum = body.checksum;
      trip.points = [];
      await putTrip(trip);
      statusUpload.textContent = `${filename} uploaded`;
      await refreshUnsyncedList();
    } else {
      statusUpload.textContent = `${filename} failed: ${body?.detail || body?.error || response.status}`;
    }
  } catch {
    statusUpload.textContent = `${filename} failed: offline`;
  }
}

// ---- start / stop ----

startButton.addEventListener("click", async () => {
  if (!navigator.geolocation) {
    showError(recordError, "This browser has no geolocation support.");
    return;
  }
  showError(recordError, null);

  currentTrip = { startedAt: isoNoMillis(new Date()), endedAt: null, points: [], synced: false, checksum: null };
  currentTrip.id = await putTrip(currentTrip);
  lastLogged = null;
  lastRawFix = null;
  state = "ACQUIRE";
  setLed(state);
  statusText.textContent = "Acquiring fix";

  await requestWakeLock();

  watchId = navigator.geolocation.watchPosition(
    (position) => {
      if (state === "BOOT") state = "ACQUIRE";
      handlePosition(position);
      if (statusText.textContent !== "Syncing") statusText.textContent = "Recording";
    },
    (err) => showError(recordError, `Location error: ${err.message}`),
    { enableHighAccuracy: true, maximumAge: 0 }
  );

  persistTimer = setInterval(() => {
    if (currentTrip) putTrip(currentTrip);
  }, BATCH_PERSIST_MS);

  startButton.classList.add("hidden");
  stopButton.classList.remove("hidden");
});

stopButton.addEventListener("click", async () => {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
  clearInterval(persistTimer);
  persistTimer = null;
  wakeLock?.release().catch(() => {});
  wakeLock = null;

  await endCurrentTripFile();
  currentTrip = null;
  state = "BOOT";
  setLed(state);
  statusText.textContent = "Not recording";
  gateHint.classList.add("hidden");
  gateButton.classList.add("hidden");

  startButton.classList.remove("hidden");
  stopButton.classList.add("hidden");
});

gateButton.addEventListener("click", () => {
  if (state === "NEAR_GATE") startSync();
});

// ---- settings ----

function renderSettings() {
  document.getElementById("device-id").value = settings.deviceId;
  document.getElementById("server-url").value = settings.serverUrl;
  document.getElementById("geofences").value = settings.geofences.length ? JSON.stringify(settings.geofences) : "";
  document.getElementById("token-status").textContent = settings.token ? "Token stored (hidden)." : "No token stored.";
}

settingsForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const tokenInput = document.getElementById("device-token").value;
  let geofences = settings.geofences;
  try {
    const raw = document.getElementById("geofences").value.trim();
    geofences = raw ? JSON.parse(raw) : [];
  } catch {
    settingsSaved.textContent = "Geofences must be valid JSON; settings not changed.";
    settingsSaved.className = "error";
    settingsSaved.classList.remove("hidden");
    return;
  }

  settings = {
    deviceId: document.getElementById("device-id").value.trim(),
    token: tokenInput || settings.token,
    serverUrl: document.getElementById("server-url").value.trim().replace(/\/$/, ""),
    geofences,
  };
  saveSettings(settings);
  document.getElementById("device-token").value = "";
  renderSettings();

  settingsSaved.textContent = "Saved.";
  settingsSaved.className = "ok";
  settingsSaved.classList.remove("hidden");
});

// ---- replay mode (Section 8A.2, 8A.7) ----

function parseCsvReplay(text) {
  const lines = text.split("\n").filter((l) => l !== "");
  if (lines[0] !== HEADER) throw new Error(`header must be exactly: ${HEADER}`);
  return lines.slice(1).map((line) => {
    const [utc, lat, lon, speedMps, course, hdop] = line.split(",");
    return {
      utc,
      lat: Number(lat),
      lon: Number(lon),
      speedMps: Number(speedMps),
      course: course === "" ? null : Number(course),
      hdop: Number(hdop),
    };
  });
}

function parseGpxReplay(text) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  const trkpts = [...doc.getElementsByTagName("trkpt")];
  const fixes = trkpts.map((pt) => ({
    lat: Number(pt.getAttribute("lat")),
    lon: Number(pt.getAttribute("lon")),
    utc: isoNoMillis(new Date(pt.getElementsByTagName("time")[0]?.textContent ?? Date.now())),
  }));

  const points = [];
  let previous = null;
  for (const fix of fixes) {
    let speedMps = 0;
    if (previous) {
      const dtS = (new Date(fix.utc) - new Date(previous.utc)) / 1000;
      const d = Math.sqrt(
        ((fix.lat - previous.lat) * 111_320) ** 2 +
          ((fix.lon - previous.lon) * 111_320 * Math.cos((fix.lat * Math.PI) / 180)) ** 2
      );
      speedMps = dtS > 0 ? d / dtS : 0;
    }
    // GPX has no logging rule baked in yet, so apply the same rule used
    // live before keeping a point.
    if (shouldLog(previous ? { utc: previous.utc, lat: previous.lat, lon: previous.lon } : null, { utc: fix.utc, lat: fix.lat, lon: fix.lon, speed_mps: speedMps })) {
      points.push({ utc: fix.utc, lat: fix.lat, lon: fix.lon, speedMps, course: null, hdop: 1.0 });
      previous = fix;
    } else if (!previous) {
      previous = fix;
    }
  }
  return points;
}

replayButton.addEventListener("click", async () => {
  showError(replayError, null);
  const file = replayFile.files[0];
  if (!file) {
    showError(replayError, "Choose a CSV or GPX file first.");
    return;
  }

  let points;
  try {
    const text = await file.text();
    points = file.name.toLowerCase().endsWith(".gpx") ? parseGpxReplay(text) : parseCsvReplay(text);
  } catch (err) {
    showError(replayError, `Could not read file: ${err.message}`);
    return;
  }
  if (points.length === 0) {
    showError(replayError, "File has no usable points.");
    return;
  }

  const speedFactor = Number(replaySpeed.value);
  const trip = { startedAt: points[0].utc, endedAt: null, points: [], synced: false, checksum: null };
  trip.id = await putTrip(trip);

  replayButton.disabled = true;
  for (let i = 0; i < points.length; i++) {
    trip.points.push(points[i]);
    renderStatus();
    if (i < points.length - 1) {
      const dtS = Math.max(0, (new Date(points[i + 1].utc) - new Date(points[i].utc)) / 1000);
      await new Promise((resolve) => setTimeout(resolve, (dtS * 1000) / speedFactor));
    }
  }
  trip.endedAt = isoNoMillis(new Date());
  await putTrip(trip);
  replayButton.disabled = false;
  await refreshUnsyncedList();
});

// ---- boot ----

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("service-worker.js").catch(() => {});
}

renderSettings();
setLed("BOOT");
refreshUnsyncedList();
