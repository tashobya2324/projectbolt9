// Upload bookkeeping (Section 8.3, Section 9.1): never delete a file on
// the device, and mark it synced only once the server's acknowledgement
// checksum matches what was sent. Pure state tracking, no SD or Wi-Fi
// calls, so it can be unit tested on a laptop (Section 8.6).
#pragma once

#include <string>
#include <unordered_map>
#include <vector>

namespace upload_tracker {

class UploadTracker {
 public:
  // Call once a file is closed and ready to be considered for upload.
  void add_pending(const std::string& filename, const std::string& checksum);

  // Call when the server acknowledges a file. Only marks it synced if
  // the acknowledged checksum matches the one recorded for it; returns
  // whether it matched.
  bool acknowledge(const std::string& filename, const std::string& acknowledged_checksum);

  bool is_synced(const std::string& filename) const;

  // Every filename not yet synced, in the order it was added.
  std::vector<std::string> pending_files() const;

 private:
  struct Entry {
    std::string checksum;
    bool synced = false;
  };
  std::vector<std::string> order_;
  std::unordered_map<std::string, Entry> entries_;
};

}  // namespace upload_tracker
