#include "words.h"
#include <stdio.h>

int main() {
  // Both a long input word and the key returned from words.cc exceed the
  // small-string capacity. Their storage crosses translation-unit boundaries.
  std::vector<std::string> words = {
    "vector", "compiler", "algorithm", "standard-library-container", "language", "algorithm"
  };
  const auto key = encode(words);
  for (const auto& word : words) puts(word.c_str());
  puts(key.c_str());
  fprintf(stderr, "unique=%zu\n", words.size());
  return static_cast<int>(key.size());
}
