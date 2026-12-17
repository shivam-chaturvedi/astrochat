#pragma once
#include <string>

namespace astro {
void setDefaultAppDataDir(const std::string& dir);
std::string getDefaultAppDataDir();
} // namespace astro
