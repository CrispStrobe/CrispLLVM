/* Plain C, linked into the C++ program through extern "C". */
int legacy_checksum(const unsigned char *bytes, int n) {
  int sum = 0;
  for (int i = 0; i < n; ++i) sum = (sum * 31 + bytes[i]) % 65521;
  return sum;
}
