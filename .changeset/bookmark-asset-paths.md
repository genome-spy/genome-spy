---
"@genome-spy/app": patch
---

<!-- category: fix -->

Relative links and images in remote bookmark notes now resolve from the bookmark
file’s directory even when the spec’s `baseUrl` lacks a trailing slash.
