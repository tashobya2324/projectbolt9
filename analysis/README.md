# analysis

The Python side of BOLT: the trip CSV format, the simulator that makes
synthetic trips for testing, and (from Section 14 step 4 onward) the
pipeline that turns many trips into cells, slow zones, and areas of
interest. See docs/SRS.md Sections 6 and 10 for the full specification.

## Setup

```
cd analysis
python -m venv .venv
.venv/Scripts/activate
pip install -r requirements.txt
```

## Tests

```
pytest
```

The tests in tests/test_trip_format.py run against the shared vectors in
sim/vectors/trip_rows.json, which the server's own validator must also
agree with.

## Simulator

```
python -m analysis.simulate --out ../sim/output
```

Writes a synthetic trip CSV file, matching the Section 6.1 format, along
a short loop with a planted stop and a planted slow zone, plus a ground
truth sidecar file naming where those were placed. The data is synthetic;
label it as such wherever it is shown, per AGENTS.md.
