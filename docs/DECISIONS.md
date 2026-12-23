# BOLT Decisions

A record of choices made on a point the SRS left unspecified, per its
Section 0, rule 5: pick the simplest option, write it here, and move on.
Most recent first. This is not for the Section 16 open questions, which get
asked rather than decided; track those in the open questions section below
instead of guessing at them.

## Open questions awaiting an answer

Copied from `docs/SRS.md` Section 16, unanswered as of December 18, 2026.
None of these block steps 1 through 8 of the build order, so work continues
without them for now.

1. ESP32 board: 30 or 38 pin. Confirm WROOM, not WROVER.
2. Which GNSS module will be bought (affects baud rate and configuration).
3. Pilot park and gate names (needed for the real geofence list).
4. ~~Is the plate to operator account mapping needed in v1, or can
   operators view trips by trip token only.~~ Answered December 18, 2026:
   trip token only. See the decision below.
5. Where the data will be hosted relative to the Data Protection and
   Privacy Act.
6. Final k value and sensitive zone list, to be agreed with UWA.
7. Which phones (Android or iPhone, which browser) the team will use for
   simulation.

## Decisions made so far

### December 23, 2026: Installed a C++ compiler per user, not machine wide

This machine had no C++ compiler, and the normal fix (`choco install
mingw`) needs an elevated shell this environment does not have.
Installed WinLibs' GCC build instead via `winget install
BrechtSanders.WinLibs.POSIX.UCRT --scope user`, which unpacks a portable
toolchain under the current user's WinGet packages folder with no
elevation. `pio test -e native` then passed all 9 cases across the three
firmware Unity test files. One real bug surfaced once it could compile:
`trip_logic.cpp` used `M_PI`, a POSIX/MSVC extension `<cmath>` does not
guarantee on MinGW; replaced it with a local `kPi` constant.

### December 23, 2026: Phone replay keeps a CSV file's rows unchanged

Section 8A.7 requires that replaying a simulated route produce the same
cells and clusters as uploading that file directly. For a CSV replay
input the simplest way to guarantee this is to keep each row's fields
exactly as given, instead of re-deriving or re-filtering them through the
logging rule a second time; only a GPX input (which has no speed, course
or hdop columns) is passed through `shouldLog` to decide which points
survive, since GPX was never filtered by the logging rule in the first
place.

### December 23, 2026: Phone batt_v is always left blank

Section 8A.3 allows `batt_v` to come from the Battery Status API "where
available." That API only exposes a 0 to 1 charge level, not a voltage,
and is removed or restricted in most current browsers (Safari and recent
Chrome). Rather than invent a fake voltage from a charge level, the phone
app always leaves `batt_v` blank, which Section 8A.3 already allows for
phone sourced trips.

### December 23, 2026: New rate limit numbers (step 11 hardening)

Section 12 asks for rate limits but, like feedback's, gives no numbers.
Picked simple limits the same way: login, 10 attempts per email per 15
minutes (counts every attempt, not just failures, to slow guessing
regardless of whether one lands); trip uploads, 20 per device per hour
(generous enough to cover retries after a dropped connection); pins, 50
per trip lifetime (an operator drops a handful per trip, not hundreds).
All three return 429, unlike feedback's existing 409; kept feedback's as
is rather than risk breaking anything calling it, logged as a small
inconsistency to clean up if this ever gets revisited.

### December 23, 2026: Security headers need the Worker in front of static files

Workers Assets serves a matching static file itself, without invoking
this Worker, so a header middleware in `index.ts` would only ever reach
`/api/` responses. Set `run_worker_first = true` in `wrangler.toml` and
added a catch-all route that calls `env.ASSETS.fetch()` itself, so the
headers apply to every response. No HSTS header: it would force HTTPS on
this origin even during local http dev, which nothing else in this
project assumes yet.

### December 23, 2026: Purge script shells out to Wrangler, raw trip age is started_at

`scripts/purge.py` (Section 12) needs no new Cloudflare credentials: it
shells out to the Wrangler CLI already set up in `server/`, the same
alternative Section 9.3 already allows for the analysis pipeline writing
to D1 without a Worker. A trip's age is measured from `started_at` (when
the drive happened), not `uploaded_at`, since that is what a retention
policy is actually about. `--mode deidentify` deletes the R2 file and
blanks `trips.file_key` but keeps the row, so trip counts in later
reports stay correct; `--mode delete` (the default) removes the row too.
Verified by hand against the local D1/R2 (both modes); not something an
automated test can easily cover without faking the Wrangler CLI.

### December 18, 2026: Feedback rate limit numbers

Section 9.1 says to rate limit feedback per trip token but gives no
number. Picked a simple pair of limits rather than design a real rate
limiting scheme: no more than 5 submissions per trip token in a trailing
60 seconds, and 50 per trip token ever (server/src/index.ts). Both are
constants in one place to adjust later if they turn out wrong in the
field.

### December 18, 2026: GET /api/feedback added for the moderation queue

Section 9.1 lists POST /api/feedback/moderate but no way to see what is
waiting to be moderated. Added GET /api/feedback (manager login,
?status= defaulting to pending) as the smallest addition that makes
moderation usable, rather than leave the manager app with an approve or
reject button and nothing to click it on.

### December 18, 2026: Operator access to their own trips is by trip token, answering open question 4

Asked the user Section 16's open question 4 directly rather than
guessing, since it touches a privacy rule (where plates may live).
Answer: trip token only, the same mechanism Section 11 already uses for
the tourist page. No plate is stored against an operator account and no
operator login exists for v1; GET /api/trips/mine and POST /api/pins
(server/src/index.ts) both take a trip_token, resolved through issues,
rather than matching a session to a stored plate list. Section 9.1's
"Operator" auth label on those two endpoints is superseded by this
answer for v1.

### December 18, 2026: The Worker serves web/ itself via Workers Assets

POST /api/auth/login's session cookie is SameSite=Lax (Section 9.1),
which a cross-origin fetch from a separately hosted static site would
not reliably carry. Rather than add CORS handling for a split origin
deployment, server/wrangler.toml's [assets] block serves web/ as static
files from the same Worker, same origin, which is also consistent with
Section 2's "Hosting v1: Cloudflare Workers (API), D1, R2, static assets
for front end" reading as one deployment unit, not two. Revisit if the
web apps ever need a separately hosted origin (a CDN, a different
domain for the public tourist page, and so on).

### December 18, 2026: Repository pivot

The project replaces an earlier, unrelated concept (a tamper proof smart
lock and fuel security system) with the GPS trip logger defined in
docs/SRS.md. That earlier implementation (a Next.js dashboard, a Supabase
schema, EMQX wiring) is removed from the working tree. It is not a decision
covered by rule 5, since the user directed the change directly, but is
logged here as the reason the repository's history has a sharp break on
this date.

### December 18, 2026: Repository layout

Followed SRS Section 3.1 exactly: firmware/, server/, analysis/, web/
(with gate/, operator/, tourist/, manager/, phone/, shared/ beneath it),
sim/ (with vectors/ beneath it), cad/, and docs/. No deviation, so no real
decision was needed here.

### December 18, 2026: The SRS's own example row does not match its own rule

Section 6.1 states that lat and lon are stored as decimal degrees with 6
decimals, but its own worked example row uses 4 decimals
(-0.5921,30.9482). These cannot both be followed. Treated the stated rule
as the real requirement and the example as a typo, since a worked example
is illustrative while a stated field rule reads as the actual contract
other code is meant to check against. The validator and the shared test
vectors in sim/vectors/trip_rows.json both require exactly 6 decimals.
Flagging this here rather than guessing silently, per Section 0 rule 5;
worth a one line check with the team before the server side validator
(Section 14 step 3) is written against the same assumption.

### December 18, 2026: 2 MB file size limit read as binary

Section 6.1 caps a trip file at 2 MB but does not say whether that means
2,000,000 bytes or 2 times 1,048,576 bytes. Picked the binary reading
(2 times 1,048,576) as the simpler, more common default for this kind of
limit. analysis/analysis/trip_format.py exposes it as a constant so it is
easy to change in one place if this guess turns out wrong.

### December 18, 2026: Device token hashing algorithm

Section 9.2 requires a memory-hard or PBKDF2 hash for passwords but does
not name an algorithm for device tokens beyond "stored as hashes."
A device token is a random 32 byte value the server itself issues, not a
low entropy secret a person chose, so a fast hash is enough to stop a
stolen database row from being replayed as the original token; SHA-256
(server/src/auth.ts) is the simplest adequate choice. Left the password
path (users.pw_hash) for the login slice, Section 14 step 5 or 6, to pick
the memory-hard or PBKDF2 hash Section 9.2 actually requires there.

### December 18, 2026: Trips.issue_id left null at upload time

POST /api/trips (server/src/index.ts) always inserts issue_id as NULL.
Matching a trip to the issue that was open when it was recorded is useful
but not part of Section 14 step 3's scope ("server core... /api/trips,
R2, tokens"); issue lifecycle is step 5. The column already allows NULL,
so this is not a schema change, just a gap to close in step 5.

### December 18, 2026: Picked current major versions of wrangler and vitest

npm install against the versions first chosen for server/package.json
(wrangler 3, vitest 2) reported 13 known vulnerabilities, several high or
critical, all in local dev tooling (wrangler's dev server, vitest's
mocker and worker pool) rather than in code the Worker ships. Since this
is a brand new project with nothing depending on the older behaviour,
moved straight to wrangler 4 and vitest 5 rather than carrying known
vulnerabilities forward; npm audit reports zero after the change.

### December 18, 2026: Feedback moderation stays with step 8, not the manager app

Section 11's table lists feedback moderation as one of the manager app's
screens, but Section 14 step 6 is "map API and manager app (heat, slow,
interest, counts)" while step 8 is explicitly "tourist page and feedback
with moderation." Followed Section 14's own split rather than Section
11's screen list, since the build order is the more specific instruction
for what belongs in which slice; the manager app's moderation screen
will be added alongside /api/feedback/moderate in step 8.

### December 18, 2026: gate_counts is written by issue and return, not a scheduled job

Section 6.2 lists a gate_counts table (gate, day, issued, returned) but
Section 9.1 never says who writes it, and no scheduled job exists yet
(Section 9.3's choice there is still open). POST /api/issue and POST
/api/return each increment their own row directly (server/src/index.ts's
bumpGateCount) rather than waiting on a job that is not built, since the
table is otherwise pointless until step 9's processing work lands.
Revisit once Section 9.3 is decided, in case a scheduled recomputation
should replace or double check these counters.

### December 18, 2026: The map API's counts layer has no geometry yet

GET /api/map/counts reads gate_counts, but that table has no lat or lon,
and there is no gates table to look one up in either; Section 16 open
question 3 (the pilot's park and gate names) is still unanswered, so a
gate's real coordinates are not known yet. Each feature in that layer's
GeoJSON carries `geometry: null`, which RFC 7946 allows for a feature
with no location, rather than inventing a placeholder coordinate.
Revisit once gate locations exist, probably as a small gates table of
their own.

### December 18, 2026: The map API's gate and park query params are accepted but not applied

Section 9.1 lists `gate` and `park` as query parameters for
/api/map/{layer}, but none of cells, clusters or slow_segments (Section
6.2) carries a gate or park column to filter on. Both parameters are
read and silently ignored for now rather than guessing at a join that
the schema does not support. Revisit once a gate or park is attached to
these tables, or a geographic boundary lookup replaces the need for one.

### December 18, 2026: No sessions table, so a session is a signed cookie instead

Section 9.1 requires a session cookie for login (HttpOnly, Secure,
SameSite=Lax) but Section 6.2's table list has no sessions table to hold
one server side. Rather than add a table the SRS does not list, the
session is the user's id, role and gate, HMAC signed with a server side
secret (server/src/session.ts) and sent back as the cookie itself; the
server verifies the signature rather than looking a row up. The signing
secret is a Cloudflare Workers secret (SESSION_SECRET), not a value in
wrangler.toml, so it stays out of git; see server/README.md for how to
set it.

### December 18, 2026: A gate account's session.gate overrides the request body's gate field

Section 9.1 lists `gate` as part of POST /api/issue's body, but a
logged-in gate account's own users.gate column is the more trustworthy
source for which gate is issuing: using the body field as-is would let
one gate's login claim to be issuing on behalf of a different gate.
server/src/index.ts uses session.gate when the account has one, and
only falls back to the body field for an account with none pinned (an
admin standing in for a gate, say). web/gate/app.js no longer asks the
user for a gate name at all, since the normal case needs none.

### December 18, 2026: Gate supply estimate assumes one shared device pool

Section 9.1's /api/gate/stats needs a "supply estimate," but Section
6.2's devices table has no gate column, so devices are not assigned to
one gate. Read this as one shared pool across every gate: active
devices minus however many are out anywhere right now
(server/src/index.ts). Revisit if devices turn out to be bought and
assigned per gate instead.

### December 18, 2026: Slow zone segments use the 50 m cell grid, not separate 100 m chunks

Section 10 step 5 asks for OpenStreetMap track geometry when available,
else 100 m chunks of the trip path, as the unit a slow zone is detected
over. Built detect_slow_zones (analysis/analysis/pipeline.py) on the same
50 m cell grid that bin_into_cells already produces instead of a second,
separate 100 m chunking scheme. A real OSM based segmentation, matching
different vehicles' paths to the same stretch of road, is a bigger piece
of work on its own; reusing the existing grid avoids building a second
spatial index for this slice and is close enough at this scale (50 m
against the suggested 100 m fallback) not to change the semantics.
Revisit if OSM geometry is added later.

### December 18, 2026: A slow zone's typical speed is an external baseline, not computed here

Section 10 step 5 compares each cell's today speed to its typical speed
but does not say how typical speed is computed. detect_slow_zones takes
typical_speed_by_cell as an argument rather than deriving it from
history inside the pipeline, since building that baseline (e.g. a
trailing median over the cells table's past days) is a cross day
operation the per-trip pipeline functions here do not own. Whatever
calls detect_slow_zones once real data exists is responsible for reading
that baseline out of the cells table first.

### December 18, 2026: Blank sats and batt_v allowed only for phone sourced trips

Section 8A.3 (the phone stand in) implies a phone trip may leave sats and
batt_v blank, since the browser Geolocation API has no equivalent reading,
while Section 6.1's core format implies every device sourced row is
complete. The validator takes an explicit allow_blank_phone_fields flag
rather than inferring the trip's source from its content, so the caller
(the phone upload path, later) states its own source instead of the
validator guessing it.
