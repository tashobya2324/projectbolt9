// Runs the same shared vectors web/shared/tripLogic.test.mjs runs,
// against the C++ port in lib/trip_logic (Section 8A.6).

#include <ArduinoJson.h>
#include <unity.h>

#include <cstdio>
#include <fstream>
#include <sstream>
#include <string>
#include <vector>

#include "trip_logic.h"

namespace {

// __FILE__ is this source file's own path, known at compile time, so the
// vectors are found the same way regardless of pio test's working
// directory at run time.
std::string vectors_path(const std::string& name) {
  std::string file = __FILE__;
  size_t pos = file.find_last_of("/\\");
  std::string dir = file.substr(0, pos);
  return dir + "/../../../sim/vectors/" + name;
}

std::string read_file(const std::string& path) {
  std::ifstream f(path);
  std::stringstream ss;
  ss << f.rdbuf();
  return ss.str();
}

// A small, portable (no timegm/_mkgmtime dependency) UTC calendar to
// epoch seconds conversion, for "YYYY-MM-DDTHH:MM:SS[.fff]Z" strings.
long days_from_civil(long y, unsigned m, unsigned d) {
  y -= m <= 2;
  const long era = (y >= 0 ? y : y - 399) / 400;
  const unsigned yoe = static_cast<unsigned>(y - era * 400);
  const unsigned doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
  const unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  return era * 146097 + static_cast<long>(doe) - 719468;
}

double parse_iso_to_epoch(const std::string& s) {
  int year, month, day, hour, minute;
  double second;
  std::sscanf(s.c_str(), "%d-%d-%dT%d:%d:%lfZ", &year, &month, &day, &hour, &minute, &second);
  const long days = days_from_civil(year, month, day);
  return static_cast<double>(days) * 86400.0 + hour * 3600.0 + minute * 60.0 + second;
}

JsonDocument load_vectors(const std::string& name) {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, read_file(vectors_path(name)));
  TEST_ASSERT_FALSE_MESSAGE(err, "failed to parse vector file");
  return doc;
}

void test_logging_rule_vectors() {
  JsonDocument doc = load_vectors("logging_rule.json");
  for (JsonObject c : doc["cases"].as<JsonArray>()) {
    trip_logic::LoggedPoint previous{};
    const trip_logic::LoggedPoint* previous_ptr = nullptr;
    if (!c["previous"].isNull()) {
      previous.utc_epoch_s = parse_iso_to_epoch(c["previous"]["utc"].as<const char*>());
      previous.lat = c["previous"]["lat"].as<double>();
      previous.lon = c["previous"]["lon"].as<double>();
      previous_ptr = &previous;
    }

    trip_logic::Fix candidate{};
    candidate.utc_epoch_s = parse_iso_to_epoch(c["candidate"]["utc"].as<const char*>());
    candidate.lat = c["candidate"]["lat"].as<double>();
    candidate.lon = c["candidate"]["lon"].as<double>();
    candidate.speed_mps = c["candidate"]["speed_mps"].as<double>();

    const bool expected = c["should_log"].as<bool>();
    const bool actual = trip_logic::should_log(previous_ptr, candidate);
    TEST_ASSERT_EQUAL_MESSAGE(expected, actual, c["name"].as<const char*>());
  }
}

void test_geofence_vectors() {
  JsonDocument doc = load_vectors("geofence.json");

  std::vector<trip_logic::Geofence> geofences;
  std::vector<std::string> names;  // own the strings; Geofence.name just points at them
  for (JsonObject g : doc["geofences"].as<JsonArray>()) {
    names.push_back(g["name"].as<const char*>());
  }
  int i = 0;
  for (JsonObject g : doc["geofences"].as<JsonArray>()) {
    geofences.push_back(trip_logic::Geofence{names[i].c_str(), g["lat"].as<double>(), g["lon"].as<double>(),
                                              g["radius_m"].as<double>()});
    i++;
  }

  for (JsonObject c : doc["cases"].as<JsonArray>()) {
    const char* actual = trip_logic::geofence_match(c["lat"].as<double>(), c["lon"].as<double>(), geofences.data(),
                                                      static_cast<int>(geofences.size()));
    if (c["expected_gate"].isNull()) {
      TEST_ASSERT_NULL_MESSAGE(actual, c["name"].as<const char*>());
    } else {
      TEST_ASSERT_NOT_NULL_MESSAGE(actual, c["name"].as<const char*>());
      TEST_ASSERT_EQUAL_STRING_MESSAGE(c["expected_gate"].as<const char*>(), actual, c["name"].as<const char*>());
    }
  }
}

void test_state_machine_vectors() {
  JsonDocument doc = load_vectors("state_machine.json");
  for (JsonObject c : doc["cases"].as<JsonArray>()) {
    trip_logic::StateInput input;
    JsonObject in = c["input"];
    if (!in["has_valid_fix"].isNull()) input.has_valid_fix = in["has_valid_fix"].as<bool>();
    if (!in["inside_gate_geofence"].isNull()) input.inside_gate_geofence = in["inside_gate_geofence"].as<bool>();
    if (!in["speed_kmh"].isNull()) input.speed_kmh = in["speed_kmh"].as<double>();
    if (!in["wifi_found"].isNull()) input.wifi_found = in["wifi_found"].as<bool>();
    if (!in["minutes_in_state"].isNull()) input.minutes_in_state = in["minutes_in_state"].as<int>();
    if (!in["sync_complete"].isNull()) input.sync_complete = in["sync_complete"].as<bool>();

    const char* actual = trip_logic::next_state(c["state"].as<const char*>(), input);
    TEST_ASSERT_EQUAL_STRING_MESSAGE(c["next_state"].as<const char*>(), actual, c["name"].as<const char*>());
  }
}

}  // namespace

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_logging_rule_vectors);
  RUN_TEST(test_geofence_vectors);
  RUN_TEST(test_state_machine_vectors);
  return UNITY_END();
}
