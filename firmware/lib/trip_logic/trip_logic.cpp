#include "trip_logic.h"

#include <cmath>
#include <cstring>
#include <limits>

namespace trip_logic {

namespace {
constexpr double kPi = 3.14159265358979323846;
constexpr double kEarthRadiusM = 6378137.0;
constexpr double kMovingSpeedMps = 1.0;
constexpr double kMovingDistanceM = 3.0;
constexpr double kMovingIntervalS = 1.0;
constexpr double kStoppedIntervalS = 10.0;
constexpr double kNearGateMaxSpeedKmh = 10.0;
constexpr int kNearGateTimeoutMin = 10;

double to_rad(double degrees) { return degrees * kPi / 180.0; }
}  // namespace

double haversine_m(double lat1, double lon1, double lat2, double lon2) {
  const double d_lat = to_rad(lat2 - lat1);
  const double d_lon = to_rad(lon2 - lon1);
  const double a = std::sin(d_lat / 2) * std::sin(d_lat / 2) +
                    std::cos(to_rad(lat1)) * std::cos(to_rad(lat2)) * std::sin(d_lon / 2) * std::sin(d_lon / 2);
  return 2 * kEarthRadiusM * std::asin(std::sqrt(a));
}

bool should_log(const LoggedPoint* previous, const Fix& candidate) {
  if (previous == nullptr) return true;

  const double dt_s = candidate.utc_epoch_s - previous->utc_epoch_s;
  const double dist_m = haversine_m(previous->lat, previous->lon, candidate.lat, candidate.lon);
  const bool moving = candidate.speed_mps > kMovingSpeedMps || dist_m > kMovingDistanceM;
  const double min_interval_s = moving ? kMovingIntervalS : kStoppedIntervalS;
  return dt_s >= min_interval_s;
}

const char* geofence_match(double lat, double lon, const Geofence* geofences, int count) {
  const char* best = nullptr;
  double best_distance = std::numeric_limits<double>::infinity();
  for (int i = 0; i < count; i++) {
    const double d = haversine_m(lat, lon, geofences[i].lat, geofences[i].lon);
    if (d <= geofences[i].radius_m && d < best_distance) {
      best = geofences[i].name;
      best_distance = d;
    }
  }
  return best;
}

const char* next_state(const char* state, const StateInput& input) {
  if (std::strcmp(state, "BOOT") == 0) {
    return "ACQUIRE";
  }
  if (std::strcmp(state, "ACQUIRE") == 0) {
    return input.has_valid_fix ? "LOGGING" : "ACQUIRE";
  }
  if (std::strcmp(state, "LOGGING") == 0) {
    return (input.inside_gate_geofence && input.speed_kmh < kNearGateMaxSpeedKmh) ? "NEAR_GATE" : "LOGGING";
  }
  if (std::strcmp(state, "NEAR_GATE") == 0) {
    if (input.wifi_found) return "SYNC";
    if (input.minutes_in_state >= kNearGateTimeoutMin) return "LOGGING";
    return "NEAR_GATE";
  }
  if (std::strcmp(state, "SYNC") == 0) {
    return input.sync_complete ? "LOGGING" : "SYNC";
  }
  return state;
}

}  // namespace trip_logic
