#include <stdint.h>

/*
 * Rewrite CSV or TSV to consecutive NUL-separated UTF-8 fields in place.
 * The buffer has space for a trailing separator. A zero result asks the host
 * to use D3. On success the high word is column count and the low word is
 * the byte length without the trailing separator.
 */
uint64_t scan(uint8_t *bytes, uint32_t length, uint32_t separator) {
    if (!length) return 0;

    uint32_t read = 0;
    uint32_t write = 0;
    uint32_t fields = 0;
    uint32_t width = 0;

    if (length >= 3 && bytes[0] == 0xef && bytes[1] == 0xbb &&
        bytes[2] == 0xbf) {
        read = 3;
        if (read == length) return 0;
    }

    for (;;) {
        if (read < length && bytes[read] == '"') {
            read++;
            for (;;) {
                if (read == length) return 0;
                uint8_t value = bytes[read++];
                if (!value) return 0;

                if (value == '"') {
                    if (read == length || bytes[read] != '"') break;
                    read++;
                }
                bytes[write++] = value;
            }
        } else {
            uint32_t start = read;
            while (read < length) {
                uint8_t value = bytes[read];
                if (value == separator || value == '\r' || value == '\n') {
                    break;
                }
                if (!value) return 0;
                read++;
            }
            if (write != start) {
                for (uint32_t i = start; i < read; i++) {
                    bytes[write++] = bytes[i];
                }
            } else {
                write = read;
            }
        }

        // Read the boundary before overwriting it with the field separator.
        uint8_t boundary = read < length ? bytes[read++] : '\n';
        bytes[write++] = 0;
        fields++;

        if (boundary == separator) continue;
        if (boundary != '\r' && boundary != '\n') return 0;
        if (boundary == '\r' && read < length && bytes[read] == '\n') read++;

        if (!width) width = fields;
        if (width != fields) return 0;
        if (read == length) return ((uint64_t)width << 32) | (write - 1);
        fields = 0;
    }
}
