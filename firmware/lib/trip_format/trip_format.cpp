#include "trip_format.h"

#include <cstdio>

namespace trip_format {

namespace {
std::string format_fixed(double value, int decimals) {
  char buf[64];
  std::snprintf(buf, sizeof(buf), "%.*f", decimals, value);
  return std::string(buf);
}
}  // namespace

std::string format_line(const Row& row) {
  std::string line = row.utc;
  line += ",";
  line += format_fixed(row.lat, 6);
  line += ",";
  line += format_fixed(row.lon, 6);
  line += ",";
  line += format_fixed(row.speed_mps, 1);
  line += ",";
  line += row.has_course ? format_fixed(row.course, 1) : "";
  line += ",";
  line += format_fixed(row.hdop, 1);
  line += ",";
  line += row.has_sats ? std::to_string(row.sats) : "";
  line += ",";
  line += row.has_batt_v ? format_fixed(row.batt_v, 2) : "";
  return line;
}

}  // namespace trip_format
