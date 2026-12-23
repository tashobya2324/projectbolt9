# Bolt Progress Log

A running, dated log of each build slice as it is finished, for anyone
picking up this project without reading every commit. docs/STATUS.md
holds only the current snapshot (what works, what is stubbed, what is
blocked); this file keeps the history of how it got there. Most recent
entry first. See docs/DECISIONS.md for the reasoning behind individual
choices made along the way.

## The GPS trip logger (current project)

### December 23, 2026: Slice 11, hardening

Added rate limits beyond feedback's existing one: login (10 attempts per
email per 15 minutes, counting every attempt so guessing is slowed
whether or not one lands), trip uploads (20 per device per hour), and
pins (50 per trip lifetime). Added scripts/purge.py, the Section 12 admin
script that deletes or de-identifies trips older than a given number of
days, shelling out to the already configured Wrangler CLI; verified by
hand against the local D1/R2 in both modes. Every response now carries a
CSP and other security headers, including static pages, which needed
wrangler.toml's `run_worker_first` so the Worker sees every request
rather than Workers Assets answering static files on its own. An
accessibility pass added `aria-live` to the dynamic status and error
text across all five web apps. The user separately reported the phone
app was not straightforward to connect to and simulate with a real
phone; still being diagnosed.

### December 23, 2026: Slice 9, firmware logic library and the backfilled phone app

Realized step 2b (the phone stand in) had been skipped after step 3 and
built it now, together with step 9, since both need the same Section
8A.6 shared logic. Wrote the shared vectors
(sim/vectors/logging_rule.json, geofence.json, state_machine.json), the
JS implementation (web/shared/tripLogic.js, verified against all three
vectors by web/shared/tripLogic.test.mjs), and its C++ port
(firmware/lib/trip_logic, trip_format, upload_tracker) with native Unity
tests. Built web/phone/: a PWA with offline storage, wake lock, the
shared logging rule and state machine driving gate sync, checksum
verified upload, settings and a CSV/GPX replay mode. This machine had no
C++ compiler; installed one per user via winget (no admin needed, see
docs/DECISIONS.md) and ran `pio test -e native`, which passed all 9
cases across the three firmware test files, confirming the C++ port
matches the JS side's vectors exactly.

### December 18, 2026: Slice 8, the tourist page and feedback with moderation

Added POST /api/feedback (rating, a short note, sanitized before
storage, rate limited per trip token with numbers picked since Section
9.1 gives none) and POST /api/feedback/moderate, plus GET /api/feedback
to list what is pending, since moderation needs something to look at.
Built the tourist web app (web/tourist/): no login, a trip token in the
URL, tap the track to rate a point, a thank you screen. Added the
manager app's moderation screen that was deferred from Slice 6. Every
endpoint in Section 9.1's table now exists; Section 14 steps 1 through 8
are done.

### December 18, 2026: Slice 7, the operator app, and a visual redesign

Asked the user Section 16 open question 4 directly, since it touches a
privacy rule: operators now reach their own trip by trip token (the same
mechanism the tourist page already uses), not a plate stored on their
account. Built GET /api/trips/mine and POST /api/pins on that basis, and
the operator web app (web/operator/): open a trip by token, a trip
summary (distance, stops, longest stop), a Leaflet track, and tap to
drop a pin.

Redesigned every web app's look after direct feedback that the first
pass looked terrible: a shared card based style (web/shared/style.css)
with one accent color, generous spacing, and system fonts, kept mobile
first and high contrast per Section 11. Set the Worker to serve web/
itself via Cloudflare's Workers Assets, so the apps and the API share an
origin and the session cookie actually works without CORS handling.

Ran the whole stack locally end to end for the first time: migrations
applied, a demo gate user, manager user, and device seeded
(server/seed.sql), and all three apps reachable in a browser. Hit one
environment quirk along the way: Wrangler's local dev server refuses
state changing requests it detects as coming from an AI agent rather
than a real browser, by design, so login and issue had to be verified by
a human in a browser, not by script.

### December 18, 2026: Slice 6, the map API and the manager app

Added GET /api/map/{layer} (heat, slow, interest, counts): k-anonymity
suppression, and a new server/src/cells.ts that converts a cell id back
to real coordinates using the same projection analysis/analysis/
pipeline.py uses, so the two agree without reading each other's source.
Built the manager web app (web/manager/) against it: Leaflet with
OpenStreetMap tiles, layer toggles, a date range, a gate counts table,
and a small supply chart. Started writing to the gate_counts table from
POST /api/issue and /api/return, since nothing else did yet. Left
feedback moderation for step 8, following Section 14's own build order
rather than Section 11's screen list; see docs/DECISIONS.md for that and
for two real schema gaps found along the way: the map API's gate and
park filters have no column to act on, and the counts layer has no gate
location to put in its geometry.

### December 18, 2026: Slice 5, the gate app and issue and return

Added login (a signed session cookie, no sessions table), PBKDF2
password hashing, POST /api/issue and /api/return, and GET
/api/gate/stats to the server, closing the gap Slice 3 left open:
trips.issue_id now gets filled in once a return closes an issue's time
window. Built the gate web app (web/gate/) against these: login, issue,
return, counts and supply, and the unreturned list, the whole screen set
Section 11 asks for that app. A gate account's own session decides which
gate it issues for, rather than trusting a client supplied field; see
docs/DECISIONS.md.

### December 18, 2026: Slice 4, the analysis pipeline

Built analysis/analysis/pipeline.py: cleaning, stop detection, cell
binning, slow zone detection, DBSCAN area of interest clustering, k
anonymity suppression, and sensitive zone blurring or delay (SRS Section
10). Tested against the trip simulator across several synthetic
vehicles, including a recall check matching Section 13's own acceptance
test: a planted stop recovered within 100 m, with every public cell and
cluster at or above k.

### December 18, 2026: Slice 3, the server core

Built server/ as a Cloudflare Worker (Hono): the D1 schema from Section
6.2, device token auth, and POST /api/trips with its checksum,
duplicate, size, and format rules. Its trip format validator agrees with
the Python one through the shared vectors in sim/vectors/trip_rows.json.
Picked current major versions of wrangler and vitest after the first
choice turned up known vulnerabilities in dev tooling; see
docs/DECISIONS.md.

### December 18, 2026: Slice 2 (data contract) and the start of Slice 1

Replaced the entire earlier project (see below) with the GPS trip logger
specification in docs/SRS.md. Laid out the repository the way that
specification asks for, wrote the pointer and process files it requires
(CLAUDE.md, docs/STATUS.md, docs/DECISIONS.md, a rewritten AGENTS.md and
README.md), and built the Section 6.1 trip CSV format: a Python
validator, the language neutral test vectors in sim/vectors/, and a
synthetic trip simulator with a planted stop and slow zone. Found and
logged a real inconsistency in the SRS itself: its stated rule for
latitude and longitude decimals does not match its own worked example
(see docs/DECISIONS.md).

## The earlier project (replaced)

On December 18, 2026 this project was given a new specification that
redefines BOLT entirely: a GPS trip logger for national park gates, sharing
only the name with the tamper proof lock and fuel security system this
section otherwise describes. That earlier implementation was removed from
the working tree in the commit that made the change; it is still readable
in git history before that commit if it is ever needed again.

## Current status, as of October 20, 2026

Built and in the repository:

* The software requirements specification, covering scope, architecture, the
  three data flow loops, functional and non functional requirements, and the
  eight week timeline to demo day.
* A Bolt design system (color tokens for light and dark, type scale, spacing,
  radius, the logo mark) covering Button, Input, Card, Stat tile, Status
  badge, and Nav item. Ported into app/globals.css as real CSS variables and
  component classes.
* The database schema (db/schema.sql): devices, telemetry, tamper_events (
  append only, enforced by a trigger), access_sessions, profiles (role based
  access, auto created on sign up), geofences, device_settings, alerts, and
  stored_files, plus row level security policies limiting authenticated
  reads and routing all writes through the service role key. The five newer
  tables are not read or written by the dashboard yet; see Next up.
* A Next.js dashboard: a fleet overview page (live map, stat tiles, tamper
  feed, device list) and a device detail page (fuel chart, tamper log, unlock
  code control), both behind a Supabase auth gate.
* Two API routes: one that will receive the EMQX Rule Engine webhook for
  telemetry and tamper events (and computes the hash chain on write), and one
  that issues a time limited, single use unlock code.
* A GitHub repository (tashobya2324/projectbolt9), with the above pushed to
  main.
* Node.js installed and the dashboard's dependencies installed and run
  locally for the first time, to confirm the scaffold actually builds.

Not started yet:

* The four manual signup steps in README.md: GitHub collaborators, the
  Supabase project, EMQX Cloud Serverless, and the Vercel import. Everything
  above currently runs against placeholder credentials and shows a plain
  message instead of real data until these are done.
* The Flutter phone simulator (GPS, accelerometer tamper detection, simulated
  fuel and lock, MQTT publish).
* Push alerts through Firebase Cloud Messaging (FR 18, FR 19).
* The EMQX Rule Engine configuration itself (the webhook route is ready to
  receive it; the rule that calls it still needs to be created once an EMQX
  deployment exists).
* The ESP32 hardware proof of concept (stretch goal, planned to run in
  parallel with cloud deployment per the SRS risk section).

## Log

### October 18, 2026

* Wrote the software requirements specification.
* Added the initial project setup checklist (README.md), the database schema
  (schema.sql, later moved to db/schema.sql), and the environment variable
  template (env.example).
* Built the Bolt design system: color, type, spacing, and radius tokens for
  light and dark, plus Button, Input, Card, Stat tile, Status badge, Nav
  item, and Chart swatches components.

### October 19, 2026

* Replaced the design system's logo mark with the eye and keyhole design, and
  updated the matching assets and documentation.

### October 20, 2026

* Initialized the git repository and connected it to
  https://github.com/tashobya2324/projectbolt9, confirmed empty, and set the
  default branch to main.
* Moved schema.sql to db/schema.sql to match the paths named in README.md,
  and added row level security policies to it.
* Scaffolded the Next.js dashboard and API layer: the fleet overview and
  device detail pages, the Button, Input, Card, Stat tile, Status badge, Nav
  item, Fleet map, Fuel chart, Tamper feed, Device list, and Unlock control
  components, the Supabase client and server helpers, and the two API routes
  described above. Every page degrades to a plain message instead of
  crashing while Supabase is not yet configured.
* Pushed the first commit to main.
* Added this file and AGENTS.md.
* Installed Node.js and ran the dashboard locally for the first time to
  confirm it builds and renders.
* Verified the running server directly: the root path redirects to
  /dashboard, /dashboard and /login both render, the unlock route answers
  with a clear not configured response instead of crashing, and the webhook
  route correctly rejects a call with no shared secret set.
* Noticed during install that next@14.2.15 carried a known security
  vulnerability and moved the project to the patched 14.2.35. A full
  `npm audit` still lists sixteen findings, one critical, mostly tied to
  Next.js advisories whose full fix is next@16.4.2, a breaking change
  (Next 15 and 16 make params, cookies, and headers asynchronous, so every
  route and page that reads them would need updating), plus a matching jump
  to Tailwind 4, which changes how its configuration works. Left as a
  decision for the team rather than done automatically; see the note added
  to AGENTS.md.
* Removed an AI co author line that had been added to a commit before this
  rule existed, by amending that commit and force pushing the correction.
* Went back through the design system's component specifications (Button,
  Card, Input, Stat tile, Status badge, Nav item) and brought the dashboard
  in line with every state they describe: four button variants instead of
  two, a focus ring on inputs, an error and hint line, a card header with an
  optional monospace meta value, a stat tile delta line, badge colors and
  spacing matched exactly, and a nav item left border that reserves its own
  space so nothing shifts on the active state. Also brought in the real Bolt
  logo mark (both the light and dark surface versions) into public/logo and
  a small Logo component that switches between them with no script, and
  fixed one real content rule violation: the sign in required error message
  had a requirement id folded into it whose own id format uses the
  character the content rule forbids, so that id was dropped from the
  message shown to a person and kept only in a code comment instead.
  Confirmed with a type check and against the running server afterward.
* Added five tables to db/schema.sql: profiles (gives every signed in person
  a role, fleet manager or supervisor, matching the two dashboard user
  classes in the SRS, filled in automatically by a trigger on sign up),
  geofences (a center point and a radius per device), device_settings (the
  telemetry interval, tamper threshold, fuel drop rate, and unlock code
  period that the functional requirements call configurable rather than
  fixed in code), alerts (a durable log of what the backend sends or should
  send as a push notification, separate from the append only tamper log),
  and stored_files (metadata for whatever lands in Cloudflare R2). All five
  have row level security matching the existing tables and a matching
  TypeScript type in lib/types.ts, but nothing in the dashboard reads or
  writes them yet. That wiring is next.
* Checked the full commit history and the local git identity: every commit
  so far is authored as the person actually working on this repository,
  with no mention of an assistant anywhere, so there was nothing left to
  remove there. Changed the rule in AGENTS.md going forward though: rather
  than no trailer at all, every commit from here on names the project
  itself as a co author instead of a person or an assistant. The four
  commits made before this rule existed were left alone rather than
  rewriting pushed history a second time for a cosmetic change.

## Next up

1. Wire the five new tables into the application: check profiles.role
   before letting someone issue an unlock code, read device_settings
   instead of the hard coded values in lib/unlockCode.ts and the webhook
   route, show geofences on the fleet map and flag a breach on ingest, give
   alerts its own feed on the dashboard and have the webhook route and a
   future Firebase integration write to it, and list stored_files wherever
   reports or firmware end up.
2. Complete the four setup steps in README.md (Supabase, EMQX, Vercel, GitHub
   collaborators), then fill in .env.local from env.example.
2. Create a fleet manager user in Supabase Auth and sign in at /login.
3. Configure the EMQX Rule Engine webhook action to call /api/webhook/emqx,
   using the JSON shape documented at the top of that file.
4. Start the Flutter phone simulator.
5. Wire up push alerts once Firebase credentials exist.
