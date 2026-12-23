// Pure logic shared with the phone app's web/shared/tripLogic.js
// (Section 8A.6): the FR2 / Section 8A.2 logging rule, the gate
// geofence test, and the Section 8.1 state machine. No hardware calls
// here (Section 8.6), so this can be unit tested on a laptop with
// PlatformIO's native environment, against the same vectors in
// sim/vectors/*.json the phone app's tests use.
#pragma once

namespace trip_logic {

double haversine_m(double lat1, double lon1, double lat2, double lon2);

struct LoggedPoint {
  double utc_epoch_s;
  double lat;
  double lon;
};

struct Fix {
  double utc_epoch_s;
  double lat;
  double lon;
  double speed_mps;
};

// previous is nullptr for the very first fix of a trip, which is always
// logged.
bool should_log(const LoggedPoint* previous, const Fix& candidate);

struct Geofence {
  const char* name;
  double lat;
  double lon;
  double radius_m;
};

// Returns nullptr if no geofence contains (lat, lon); otherwise the name
// of the nearest one that does.
const char* geofence_match(double lat, double lon, const Geofence* geofences, int count);

struct StateInput {
  bool has_valid_fix = false;
  bool inside_gate_geofence = false;
  double speed_kmh = 0;
  bool wifi_found = false;
  int minutes_in_state = 0;
  bool sync_complete = false;
};

// state and the return value are one of "BOOT", "ACQUIRE", "LOGGING",
// "NEAR_GATE", "SYNC" (Section 8.1).
const char* next_state(const char* state, const StateInput& input);

}  // namespace trip_logic
