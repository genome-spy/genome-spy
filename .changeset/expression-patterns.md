---
"@genome-spy/core": major
---

<!-- category: fix -->

Expression functions `regexp`, `test`, and `split` now reject invalid patterns
instead of converting them implicitly.

Pass a string or regular expression as the pattern and a string for any `regexp`
flags. For example, replace `split(datum.label, 0)` with
`split(datum.label, '0')`.
