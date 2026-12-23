#include <unity.h>

#include "trip_format.h"

namespace {

void test_formats_a_full_device_row() {
  trip_format::Row row;
  row.utc = "2027-05-04T06:12:01Z";
  row.lat = -0.5921;
  row.lon = 30.9482;
  row.speed_mps = 2.3;
  row.course = 88.0;
  row.hdop = 0.9;
  row.sats = 11;
  row.batt_v = 4.07;

  TEST_ASSERT_EQUAL_STRING("2027-05-04T06:12:01Z,-0.592100,30.948200,2.3,88.0,0.9,11,4.07",
                            trip_format::format_line(row).c_str());
}

void test_leaves_phone_only_fields_blank() {
  trip_format::Row row;
  row.utc = "2027-05-04T06:12:01Z";
  row.lat = -0.5921;
  row.lon = 30.9482;
  row.speed_mps = 0.0;
  row.has_course = false;
  row.hdop = 1.2;
  row.has_sats = false;
  row.has_batt_v = false;

  TEST_ASSERT_EQUAL_STRING("2027-05-04T06:12:01Z,-0.592100,30.948200,0.0,,1.2,,",
                            trip_format::format_line(row).c_str());
}

}  // namespace

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_formats_a_full_device_row);
  RUN_TEST(test_leaves_phone_only_fields_blank);
  return UNITY_END();
}
