# BOLT

A low cost GPS trip logger that a national park gate issues to each tourist
vehicle, plus the gate sync, server, and dashboards that turn many trips
into anonymous maps. See `docs/SRS.md` for the full specification; this
file is just the map of the repository and where to start.

## Read this first

* `docs/SRS.md`: the complete specification. Read it in full before
  changing anything; its Section 0 is binding on any agent working here.
* `CLAUDE.md`: a short pointer to the SRS, for an agent opening this repo
  cold.
* `AGENTS.md`: this repository's standing rules (commit style, attribution,
  secrets, destructive actions), on top of the SRS's own Section 0 rules.
* `docs/STATUS.md`: what works, what is stubbed, and what is blocked, kept
  current after every build slice.
* `docs/DECISIONS.md`: every choice made on a point the SRS left
  unspecified, plus the open questions still waiting on an answer from the
  team (SRS Section 16).

## Repository layout

```
CLAUDE.md, AGENTS.md          agent facing pointers and rules
docs/            SRS.md, STATUS.md, DECISIONS.md
firmware/        PlatformIO project for the ESP32 device (src/, lib/, test/)
server/          Cloudflare Worker: the API and database migrations
analysis/        Python processing: cells, slow zones, areas of interest
web/             four vanilla JS apps: gate/ operator/ tourist/ manager/,
                 plus the phone/ stand in device and shared/ helpers
sim/             trip simulator and the shared test vectors in vectors/
cad/             the device case generator and its STL output
```

## Build order

The SRS's Section 14 lays out twelve vertical slices, each finished and
tested before the next starts. Steps 1 through 8 need no hardware and can
start immediately; steps 9 and 10 need the physical ESP32 prototype.
`docs/STATUS.md` tracks which slice the project is currently on.

## Getting started per module

Each module gets its own setup instructions as its slice is built (a
PlatformIO project for firmware/, Wrangler for server/, a virtual
environment for analysis/, nothing beyond a static file server for web/).
Nothing here needs a paid plan: see the SRS's Section 2 for the free tier
limits each service is expected to stay inside.
