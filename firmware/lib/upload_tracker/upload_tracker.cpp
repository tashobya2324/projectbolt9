#include "upload_tracker.h"

namespace upload_tracker {

void UploadTracker::add_pending(const std::string& filename, const std::string& checksum) {
  if (entries_.find(filename) == entries_.end()) {
    order_.push_back(filename);
  }
  entries_[filename] = Entry{checksum, false};
}

bool UploadTracker::acknowledge(const std::string& filename, const std::string& acknowledged_checksum) {
  auto it = entries_.find(filename);
  if (it == entries_.end()) return false;
  if (it->second.checksum != acknowledged_checksum) return false;
  it->second.synced = true;
  return true;
}

bool UploadTracker::is_synced(const std::string& filename) const {
  auto it = entries_.find(filename);
  return it != entries_.end() && it->second.synced;
}

std::vector<std::string> UploadTracker::pending_files() const {
  std::vector<std::string> pending;
  for (const auto& filename : order_) {
    auto it = entries_.find(filename);
    if (it != entries_.end() && !it->second.synced) {
      pending.push_back(filename);
    }
  }
  return pending;
}

}  // namespace upload_tracker
