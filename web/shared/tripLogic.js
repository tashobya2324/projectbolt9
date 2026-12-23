// Pure logic shared with firmware/lib's C++ (Section 8A.6): the logging
// rule (FR2 / Section 8A.2), the gate geofence test, and the Section 8.1
// state machine. No hardware or browser calls here, so the exact same
// decisions can be checked against sim/vectors/*.json from both sides.

const EARTH_RADIUS_M = 6378137.0;

export function haversineM(lat1, lon1, lat2, lon2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a));
}

const MOVING_SPEED_MPS = 1.0;
const MOVING_DISTANCE_M = 3.0;
const MOVING_INTERVAL_S = 1.0;
const STOPPED_INTERVAL_S = 10.0;

/**
 * previous: null, or { utc, lat, lon } of the last logged point.
 * candidate: { utc, lat, lon, speed_mps } being considered for logging.
 * utc may be an ISO string or anything `new Date()` accepts.
 */
export function shouldLog(previous, candidate) {
  if (previous === null) return true;

  const dtS = (new Date(candidate.utc) - new Date(previous.utc)) / 1000;
  const distM = haversineM(previous.lat, previous.lon, candidate.lat, candidate.lon);
  const moving = candidate.speed_mps > MOVING_SPEED_MPS || distM > MOVING_DISTANCE_M;
  const minIntervalS = moving ? MOVING_INTERVAL_S : STOPPED_INTERVAL_S;
  return dtS >= minIntervalS;
}

/**
 * geofences: [{ name, lat, lon, radius_m }]. Returns the name of the
 * nearest geofence containing (lat, lon), or null if none does.
 */
export function geofenceMatch(lat, lon, geofences) {
  let best = null;
  let bestDistance = Infinity;
  for (const g of geofences) {
    const d = haversineM(lat, lon, g.lat, g.lon);
    if (d <= g.radius_m && d < bestDistance) {
      best = g.name;
      bestDistance = d;
    }
  }
  return best;
}

const STATES = ["BOOT", "ACQUIRE", "LOGGING", "NEAR_GATE", "SYNC"];
const NEAR_GATE_TIMEOUT_MIN = 10;
const NEAR_GATE_MAX_SPEED_KMH = 10;

/** input's keys depend on state: see sim/vectors/state_machine.json. */
export function nextState(state, input) {
  switch (state) {
    case "BOOT":
      return "ACQUIRE";
    case "ACQUIRE":
      return input.has_valid_fix ? "LOGGING" : "ACQUIRE";
    case "LOGGING":
      return input.inside_gate_geofence && input.speed_kmh < NEAR_GATE_MAX_SPEED_KMH ? "NEAR_GATE" : "LOGGING";
    case "NEAR_GATE":
      if (input.wifi_found) return "SYNC";
      if (input.minutes_in_state >= NEAR_GATE_TIMEOUT_MIN) return "LOGGING";
      return "NEAR_GATE";
    case "SYNC":
      return input.sync_complete ? "LOGGING" : "SYNC";
    default:
      throw new Error(`unknown state: ${state}`);
  }
}

export { STATES };
