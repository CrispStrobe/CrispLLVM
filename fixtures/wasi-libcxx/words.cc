#include "words.h"
#include <algorithm>

std::string encode(std::vector<std::string>& words) {
  words.push_back("editor");
  std::sort(words.begin(), words.end());
  words.erase(std::unique(words.begin(), words.end()), words.end());

  std::string key;
  for (int i = 0; i < repeats; ++i) {
    for (const auto& word : words) key.push_back(word.front());
  }
  return key;
}
