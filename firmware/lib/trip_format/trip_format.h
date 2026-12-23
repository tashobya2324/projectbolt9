// Formats one Section 6.1 trip CSV row. The inverse of
// analysis/analysis/trip_format.py's validator and
// server/src/tripFormat.ts's validator: this writes a row those two
// must accept, rather than checking one.
#pragma once

#include <string>

namespace trip_format {

constexpr const char* kHeader = "utc,lat,lon,speed_mps,course,hdop,sats,batt_v";

struct Row {
  std::string utc;  // already formatted, e.g. "2027-05-04T06:12:01Z"
  double lat;
  double lon;
  double speed_mps;
  double course;
  bool has_course = true;  // false leaves the field blank (Section 8A.3)
  double hdop;
  int sats;
  bool has_sats = true;
  double batt_v;
  bool has_batt_v = true;
};

std::string format_line(const Row& row);

}  // namespace trip_format
