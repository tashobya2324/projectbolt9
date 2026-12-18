# BOLT

A GPS trip logger for national park gates: an offline capable ESP32 device
(plus a phone stand in for testing before hardware exists), a gate sync
step, a Cloudflare server, and four web views.

Read `docs/SRS.md` in full before changing anything. Its Section 0,
"Instructions for Claude Code," is binding: work in small vertical slices in
the order given in its Section 14, test and commit each slice, and update
`docs/STATUS.md` after every one. Log any choice you had to make on an
unspecified point in `docs/DECISIONS.md` rather than guessing silently.

This repository's own standing rules, which apply on top of the SRS, are in
`AGENTS.md`.
