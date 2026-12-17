#include "NativePaths.h"
#include <mutex>

namespace astro {
namespace {
std::mutex g_dir_mutex;
std::string g_default_data_dir;
}

void setDefaultAppDataDir(const std::string& dir) {
  std::lock_guard<std::mutex> lock(g_dir_mutex);
  g_default_data_dir = dir;
}

std::string getDefaultAppDataDir() {
  std::lock_guard<std::mutex> lock(g_dir_mutex);
  return g_default_data_dir;
}
} // namespace astro
