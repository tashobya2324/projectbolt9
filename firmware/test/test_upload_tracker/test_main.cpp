#include <unity.h>

#include "upload_tracker.h"

namespace {

void test_pending_before_acknowledgement() {
  upload_tracker::UploadTracker tracker;
  tracker.add_pending("D007_20270504T061201Z.csv", "abc123");
  TEST_ASSERT_FALSE(tracker.is_synced("D007_20270504T061201Z.csv"));
  TEST_ASSERT_EQUAL(1, tracker.pending_files().size());
}

void test_acknowledging_the_right_checksum_marks_synced() {
  upload_tracker::UploadTracker tracker;
  tracker.add_pending("D007_20270504T061201Z.csv", "abc123");
  TEST_ASSERT_TRUE(tracker.acknowledge("D007_20270504T061201Z.csv", "abc123"));
  TEST_ASSERT_TRUE(tracker.is_synced("D007_20270504T061201Z.csv"));
  TEST_ASSERT_EQUAL(0, tracker.pending_files().size());
}

void test_acknowledging_the_wrong_checksum_does_not_mark_synced() {
  upload_tracker::UploadTracker tracker;
  tracker.add_pending("D007_20270504T061201Z.csv", "abc123");
  TEST_ASSERT_FALSE(tracker.acknowledge("D007_20270504T061201Z.csv", "wrong"));
  TEST_ASSERT_FALSE(tracker.is_synced("D007_20270504T061201Z.csv"));
}

void test_multiple_files_tracked_independently() {
  upload_tracker::UploadTracker tracker;
  tracker.add_pending("a.csv", "aaa");
  tracker.add_pending("b.csv", "bbb");
  tracker.acknowledge("a.csv", "aaa");
  auto pending = tracker.pending_files();
  TEST_ASSERT_EQUAL(1, pending.size());
  TEST_ASSERT_EQUAL_STRING("b.csv", pending[0].c_str());
}

}  // namespace

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_pending_before_acknowledgement);
  RUN_TEST(test_acknowledging_the_right_checksum_marks_synced);
  RUN_TEST(test_acknowledging_the_wrong_checksum_does_not_mark_synced);
  RUN_TEST(test_multiple_files_tracked_independently);
  return UNITY_END();
}
