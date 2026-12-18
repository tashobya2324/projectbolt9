# BOLT Status

What works, what is stubbed, and what is blocked, kept current after every
vertical slice (docs/SRS.md Section 0, rule 2). Most recent slice first.

## Current state, as of December 18, 2026

### Works

* The repository layout matches SRS Section 3.1: firmware/{src,lib,test},
  server/{src,migrations,test}, analysis/{analysis,tests}, web/{gate,
  operator,tourist,manager,phone,shared}, sim/vectors, cad.
* The Section 6.1 trip CSV format has a Python validator
  (analysis/analysis/trip_format.py): file name pattern, header, row
  field rules, the 2 MB size limit, and first bad line reporting. Tested
  against the language neutral vectors in sim/vectors/trip_rows.json
  (analysis/tests/test_trip_format.py).
* A trip simulator (analysis/analysis/simulate.py) generates a synthetic
  trip along a rectangular loop with a planted stop and a planted slow
  zone, plus a ground truth sidecar file. Its output is checked against
  the format validator in analysis/tests/test_simulate.py. All of its
  output is synthetic; it is never to be shown as a real trip.
* A GitHub Actions workflow (.github/workflows/test.yml) runs the
  analysis test suite (pytest) on every push and pull request.
* docs/STATUS.md, docs/DECISIONS.md, CLAUDE.md, AGENTS.md, and README.md
  are all rewritten for this project; none still describe the earlier,
  unrelated tamper lock and fuel system.

### Stubbed

* firmware/, server/, web/, cad/ are empty skeleton directories; no slice
  touching them has started.
* The server side trip format validator (TypeScript, to agree with the
  same sim/vectors/trip_rows.json) has not been written yet; it belongs
  to Section 14 step 3.
* The analysis pipeline itself (cleaning, stop detection, cell binning,
  slow zone detection, clustering, k anonymity) has not been written yet;
  it belongs to Section 14 step 4. requirements.txt only lists pytest so
  far; pandas, numpy, scikit-learn, shapely, and pyproj will be added
  when that step starts.

### Blocked

Nothing yet. Steps 3 through 8 of the build order need no hardware and no
answer to the Section 16 open questions (see docs/DECISIONS.md), so work
continues without them for now. Steps 9 and 10 (firmware on the physical
ESP32) are blocked until hardware is assembled.

## Next slice

Section 14 step 3: server core. Cloudflare Worker project, D1 migrations
for the schema in Section 6.2, a trip format validator in TypeScript
matching sim/vectors/trip_rows.json, the POST /api/trips endpoint, R2
storage of the raw file, and device token auth.
