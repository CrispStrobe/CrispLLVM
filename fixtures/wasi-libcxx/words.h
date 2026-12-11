#pragma once

#include <string>
#include <vector>

#ifndef _LIBCPP_VERSION
#error This fixture must use LLVM libc++
#endif

inline constexpr int repeats = 7;
std::string encode(std::vector<std::string>& words);
