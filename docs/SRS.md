# BOLT: Software Requirements Specification (SRS)

Version 0.1 · 18 December 2026 · Status: draft for the first build

BOLT is a low-cost GPS trip logger that a national-park gate issues to each tourist vehicle, plus the gate sync, server and dashboards that turn many trips into anonymous maps. This document is the build brief. Read it fully before writing code.

---

## 0. Instructions for Claude Code

1. Work in small vertical slices in the order given in Section 14. Finish and test one slice before starting the next.
2. After each slice: run its tests, commit with a clear message, and update `docs/STATUS.md` with what works, what is stubbed and what is blocked.
3. Never disable TLS certificate verification, anywhere, including on the ESP32. If certificate handling blocks you, stop and report it.
4. Never commit secrets (tokens, passwords, keys). Use `.env` files that are git-ignored plus an `.env.example`.
5. Do not invent requirements. If something is unspecified, choose the simplest option, record it in `docs/DECISIONS.md`, and move on. Ask the user only when a wrong guess would be expensive (hardware pin changes, data format changes, privacy rules).
6. Label all synthetic or sample data as synthetic. Never present generated data as real results.
7. Keep the API plain HTTPS and JSON and the SQL plain SQLite-compatible so the service can later move from Cloudflare to a rented server.
8. The device must work with no network. Offline logging is the core feature; everything else is secondary.
9. Hardware is not yet assembled. Write firmware so it can also compile and run its logic tests on a laptop (see Section 8.6), and build the phone stand-in (Section 8A) so the system can be simulated with phones first.
10. Phone data and device data are different sources. Never mix them in pilot evaluation figures.

---

## 1. Purpose and scope

### 1.1 Problem
Uganda's game-drive parks do not measure where tourist vehicles go, where they stop or bunch up, or which tracks are heavily used or damaged. Managers rely on gate counts and anecdote. (The claim that vehicles are stuck in jams for hours is an unverified operator anecdote; do not state it as fact in any UI text.)

### 1.2 Product
- **Logger:** a battery-powered ESP32 device with a GNSS module and microSD card. It records trips offline.
- **Phone stand-in:** a phone web app that behaves like the logger (records GPS, queues trips offline, uploads at the gate), so the whole system can be built, simulated and field-tested before the hardware exists. See Section 8A.
- **Gate sync:** when the vehicle returns to the gate, the device joins the gate Wi-Fi and uploads its trip files over HTTPS.
- **Server:** stores files, processes many trips into anonymous aggregate layers.
- **Web apps:** gate desk, operator dashboard, tourist feedback page, manager map view.

### 1.3 In scope (v1)
Offline logging, automatic gate upload, gate issue/return records, server processing (heatmap, slow zones, areas of interest, counts), four web views, tourist feedback, supply counts per gate.

### 1.4 Out of scope (v1)
Live tracking or alerts, cellular or satellite links, accelerometer or road-quality sensing, speed enforcement, wildlife tracking, payments or ticketing, a Raspberry Pi at the gate, native mobile apps, any claim that BOLT reduces congestion.

### 1.5 Users
| Role | Needs |
| --- | --- |
| Gate staff | Issue and return devices fast; see counts and supply |
| Operators and drivers | Fit device in under a minute; get a trip summary; label places |
| Tourists | Optionally rate a place on their own track |
| Park managers (UWA) | Aggregate maps, counts, supply chart |
| Project team | Raw data, evaluation metrics |

### 1.6 Definitions
Trip: one device's recording between gate issue and gate return. Cell: a grid square of about 50 m. k-anonymity: a public cell is shown only if at least k different vehicles contributed (k = 5 default, configurable). HDOP: horizontal dilution of precision.

---

## 2. Constraints and assumptions

- Budget is small. Parts are commodity (see Section 7). Software uses free tiers first.
- Hosting v1: Cloudflare Workers (API), D1 (SQLite), R2 (files), static assets for front end. Free-tier limits to respect: 100,000 requests/day, 10 ms CPU per request, D1 500 MB per database. Re-check current limits before relying on them.
- Heavy analysis cannot run inside a Worker request. Run it as a scheduled job (Cron Trigger or a Python script run on a laptop against exported data). Document which.
- Front end: vanilla HTML, CSS and JavaScript (ES modules). No framework, no build step beyond optional bundling. Map: Leaflet with OpenStreetMap tiles.
- Gate has mains power and internet. Vehicles have a 5 V USB socket (assumed).
- Data protection: Uganda Data Protection and Privacy Act, 2019. Plate numbers are personal data.

---

## 3. System architecture

```
 VEHICLE (offline)              GATE                       CLOUD
 GNSS -> ESP32 -> microSD  --Wi-Fi-->  Router  --HTTPS-->  API (Worker)
 battery + USB                         issue/return desk     R2 raw files
                                                             D1 tables
                                                             scheduled analysis
                                                             static web apps
```

Data flows one way: vehicle -> gate -> cloud. Dashboards read aggregates only. The device never stores a plate number; the mapping lives in the `issues` table.

### 3.1 Repository layout

```
bolt/
  CLAUDE.md                 (short pointer to this SRS and the rules in Section 0)
  docs/        SRS.md, STATUS.md, DECISIONS.md
  firmware/    PlatformIO project (ESP32, Arduino framework)
    src/ lib/ test/
  server/      Cloudflare Worker (TypeScript or JavaScript), migrations/, test/
  analysis/    Python processing (pandas, numpy, scikit-learn), tests/
  web/         gate/ operator/ tourist/ manager/ phone/ shared/ (vanilla JS)
  sim/         trip simulator, synthetic data generator, vectors/ (shared test vectors)
  cad/         case generator (Python) and STL files
```

---

## 4. Functional requirements

Priority: M = must, S = should, C = could.

| ID | Requirement | Pri |
| --- | --- | --- |
| FR1 | Device logs UTC time, latitude, longitude, speed, course, HDOP, satellite count and battery voltage to microSD | M |
| FR2 | Device logs at 1 Hz when speed is above 1 m/s and once per 10 s when stopped | M |
| FR3 | Logging starts automatically at power-on; power loss loses at most 30 s of data | M |
| FR4 | Device uploads unsynced files automatically near the gate and keeps every file until the server acknowledges it | M |
| FR5 | Gate records issue and return: device, plate, gate, times | M |
| FR6 | Server produces heatmap, slow-zone and area-of-interest layers with k-anonymity suppression | M |
| FR7 | Operator sees own trips, a trip summary, and can drop a labelled pin on their own track | S |
| FR8 | Tourist opens a QR-linked page and rates a point on their own track | S |
| FR9 | Gate and manager views show daily issued/returned counts, running average and device supply | S |
| FR10 | Unreturned or never-synced trips are flagged to the gate | S |
| FR11 | A phone can act as a stand-in device: records GPS in the same trip format, stores offline, uploads through the same API, and is tagged as `phone` so its data is never mixed with real-device pilot results | M |
| FR12 | The same trip data can be replayed from a file or the simulator through the full pipeline without any hardware or phone | M |

## 5. Non-functional requirements

| ID | Requirement | Target |
| --- | --- | --- |
| NFR1 | Battery life per charge | 12 h or more |
| NFR2 | Case survives a hot parked vehicle | No deformation at 60 C surface |
| NFR3 | Driver fits the device | Under 1 min, no tools |
| NFR4 | Unit cost at prototype scale | At most UGX 135,000 (estimate) |
| NFR5 | Upload after return | Under 10 min with 20 devices |
| NFR6 | Privacy | No public cell with fewer than k vehicles |
| NFR7 | Web pages usable on a mid-range phone on 3G | First load under 300 KB excluding map tiles |
| NFR8 | Server API p95 latency | Under 500 ms for reads at pilot scale |

---

## 6. Data specification

### 6.1 Trip file (CSV, UTF-8, LF line endings)

File name: `D<deviceID>_<UTCstart>.csv`, for example `D007_20270504T061201Z.csv`. Device ID is 3 or more digits.

Header (exact):
```
utc,lat,lon,speed_mps,course,hdop,sats,batt_v
```
Example (synthetic):
```
2027-05-04T06:12:01Z,-0.5921,30.9482,0.0,0.0,1.2,9,4.08
```
Rules: one row per fix; latitude and longitude as decimal degrees with 6 decimals; speed in m/s with 1 decimal; all fixes are stored, even poor ones (filtering happens on the server); max file size 2 MB; a new file starts after each successful sync once movement resumes, or at boot.

### 6.2 Database tables (SQLite/D1)

| Table | Columns |
| --- | --- |
| devices | id TEXT PK, kind TEXT ('device' or 'phone'), token_hash TEXT, status TEXT, created_at TEXT |
| issues | id INTEGER PK, device_id, plate TEXT, gate TEXT, party_size INTEGER NULL, issued_at TEXT, returned_at TEXT NULL, trip_token TEXT UNIQUE |
| trips | id INTEGER PK, device_id, issue_id NULL, file_key TEXT, checksum TEXT UNIQUE, source TEXT ('device' or 'phone'), points INTEGER, started_at, ended_at, processed INTEGER DEFAULT 0 |
| cells | cell_id TEXT, day TEXT, vehicles INTEGER, dwell_s INTEGER, mean_speed REAL, PRIMARY KEY (cell_id, day) |
| clusters | id INTEGER PK, lat REAL, lon REAL, vehicles INTEGER, kind TEXT, day_from, day_to |
| slow_segments | id INTEGER PK, geom TEXT (GeoJSON), vehicles INTEGER, median_speed REAL, typical_speed REAL |
| feedback | id INTEGER PK, trip_token, lat REAL, lon REAL, rating INTEGER, text TEXT, status TEXT DEFAULT 'pending', created_at |
| pins | id INTEGER PK, issue_id, lat, lon, label TEXT, created_at |
| gate_counts | gate TEXT, day TEXT, issued INTEGER, returned INTEGER, PRIMARY KEY (gate, day) |
| users | id INTEGER PK, email TEXT UNIQUE, pw_hash TEXT, role TEXT (gate, operator, manager, admin), gate TEXT NULL |

Plates exist only in `issues`. Aggregates never carry plates. All derived tables can be rebuilt from the raw files in R2. Use migrations (`server/migrations/NNNN_name.sql`).

### 6.3 Cell ids
Project lat/lon to a local metric grid (Web Mercator is acceptable at this latitude if the cell size is applied consistently) and name cells `<x>_<y>` at 50 m. Make cell size a configuration constant.

---

## 7. Hardware specification

One device:

| Part | Spec |
| --- | --- |
| MCU | ESP32 DevKit, WROOM (not WROVER), 30 or 38 pin (user to confirm) |
| GNSS | ATGM336H, NEO-M8N or NEO-6M, 3.3 V UART, 9600 baud default, patch antenna |
| Storage | microSD SPI module (3.3 V logic) and 8-32 GB FAT32 card |
| Power | Protected 18650 cell, TP4056 USB-C charger with protection, MT3608 boost set to 5.0 V, slide switch |
| Indicators | 2 LEDs (GPIO25 fix, GPIO26 status) with 330 ohm resistors |
| Battery sense | 100k/100k divider to GPIO34 (ADC1) |
| Case | Two-part printed case, PETG or ASA (generator in `cad/`) |

Pin map (do not change without asking the user):

| Function | Pin |
| --- | --- |
| GNSS RX (ESP32 receives) / TX | GPIO16 / GPIO17 (UART2) |
| SD CS / SCK / MISO / MOSI | GPIO5 / 18 / 19 / 23 (VSPI) |
| LEDs | GPIO25, GPIO26 |
| Battery sense | GPIO34 |

Safety rule: never connect raw cell voltage to the ESP32 VIN. The cell feeds the boost converter which feeds the board's 5 V pin.

---

## 8. Firmware requirements (`firmware/`)

Toolchain: PlatformIO, Arduino framework for ESP32, TinyGPSPlus, SD and WiFi and WiFiClientSecure libraries.

### 8.1 State machine

| State | Entry | Behaviour |
| --- | --- | --- |
| BOOT | Power on | Mount SD; read device ID and token from flash config; count unsynced files; set LEDs |
| ACQUIRE | After boot | Wait for valid fix (sats >= 4); blink fix LED |
| LOGGING | Valid fix | Log per FR2; flush every 30 s; log battery voltage |
| NEAR_GATE | Inside gate geofence (default 150 m radius) and speed under 10 km/h | Close current file; enable Wi-Fi; scan for gate SSID |
| SYNC | Gate SSID found | After random delay 0-30 s, upload each unsynced file; mark synced only on matching acknowledgement |

After sync completes the device waits in a low-activity state and starts a new file when movement resumes. If Wi-Fi is not found within 10 minutes, return to LOGGING (the gate may be out of range) and retry on the next approach.

### 8.2 Configuration (stored in flash, set over USB serial)
Device ID, device token, gate SSID and password, gate geofence list (name, lat, lon, radius), server host, thresholds (moving speed, stopped interval, flush interval). Provide a serial console command set: `config show`, `config set <key> <value>`, `files`, `sync now`, `status`. Never print the token in full.

### 8.3 Reliability
Flush every 30 s; never delete files on the device; watchdog timer enabled; SD errors raise a visible LED pattern and continue retrying; handle card removal without crashing; random back-off before upload.

### 8.4 Security
Per-device token in an `Authorization: Bearer` header. Validate the server certificate against a bundled root CA (document how to update it). Never use `setInsecure()` or equivalent.

### 8.5 Power
Read battery voltage every 60 s and log with each row. Below 3.3 V close files and enter deep sleep with a wake on power-restore.

### 8.6 Testability
Put pure logic (state transitions, geofence test, interval decision, CSV line formatting, upload bookkeeping) in `firmware/lib/` with no hardware calls, and unit test it with PlatformIO's native environment on a laptop. A hardware abstraction layer wraps GNSS, SD and Wi-Fi so tests can use fakes.

---

## 8A. Phone stand-in device (`web/phone/`) — required in v1

Purpose: let the team simulate and field-test the whole system with a phone before the ESP32 prototype is built, and keep it as a permanent test tool. It is a stand-in, not the product: the pilot's accuracy and battery claims come from the real device only.

### 8A.1 Form
A vanilla-JS progressive web app (installable, works offline after first load via a service worker) served over HTTPS from the same static hosting. No native app in v1. Add a manifest and icons.

### 8A.2 Behaviour
| Function | Requirement |
| --- | --- |
| Start trip | Button. Requests location permission. Starts `navigator.geolocation.watchPosition` with high accuracy. Requests a Screen Wake Lock so recording continues; shows a clear warning if the browser refuses it |
| Logging rule | Same as FR2: record a point when moving (speed above 1 m/s or distance moved over 3 m since last point) at up to 1 per second, and one per 10 s when stopped |
| Offline store | Write points to IndexedDB in batches every 30 s; survive page reload and app restart; show points stored and trip length |
| Trip file | Build the CSV exactly as in Section 6.1 when the trip ends or when sync starts |
| Gate sync | Button "I'm at the gate" plus automatic prompt when inside a configured geofence. Upload each unsynced trip to `/api/trips` with a phone-device token. Delete local data only after a matching checksum acknowledgement, as on the real device |
| Status | Show GPS accuracy, points stored, unsynced trips, upload result. Mirror the device's two LED states with on-screen indicators |
| Settings | Device ID, token (entered once, stored locally, never displayed in full), server URL, gate geofence list |
| Replay mode | Load a GPX or the Section 6.1 CSV and "drive" it at 1x to 20x speed through the same code path, so a simulated trip can be produced indoors and uploaded |

### 8A.3 Field mapping to the trip format
The browser Geolocation API gives latitude, longitude, accuracy (metres), speed, heading and timestamp. It does not give HDOP or satellite count. Mapping:

| CSV column | From phone |
| --- | --- |
| utc | position timestamp converted to UTC ISO 8601 |
| lat, lon | coordinates |
| speed_mps | `coords.speed`; if null, derive from successive positions |
| course | `coords.heading`; blank when stationary or null |
| hdop | `accuracy_m / 5`, one decimal (documented approximation, so accuracy above 25 m maps to HDOP above 5) |
| sats | blank (unknown) |
| batt_v | blank, or from the Battery Status API where available |

The server and pipeline must treat a blank `sats` as unknown: skip the satellite-count filter for `phone` trips and rely on the derived HDOP and the speed and jump checks. Blank cells are valid for `sats` and `batt_v` only when the trip's source is `phone`.

### 8A.4 Server support
- `devices.kind` is `device` or `phone`. `trips.source` is copied from the uploading token's kind. Phone tokens are issued by an admin or gate user, one per phone, revocable.
- Analysis outputs must be able to include or exclude phone data (a query flag, default exclude on public and pilot layers). Never mix phone and device data in pilot evaluation figures.
- Uploads from `phone` tokens follow the same limits and checksum rules as the device.

### 8A.5 Known phone limits (document in the app's help page)
- Browsers pause or throttle background pages. The screen must stay on and the page in the foreground during a trip; test the Wake Lock on each target phone (iOS and Android differ).
- Phone GNSS accuracy, power use and in-vehicle fix behaviour differ from the ESP32 module. Results from the phone do not validate the device's accuracy or battery life.
- Geolocation needs HTTPS and the user's permission each session on some browsers.

### 8A.6 Shared logic and test vectors
The logging rule, geofence test and stopped/moving interval decision exist twice (C++ in firmware, JavaScript on the phone). To keep them identical, write language-neutral test vectors in `sim/vectors/*.json` (input sequence of fixes and expected log decisions, geofence inside/outside, state transitions). Both the firmware native tests and the phone app's tests must pass the same vectors. Changing a rule means updating the vectors first.

### 8A.7 Acceptance
- A 30-minute phone drive produces a trip file that passes the Section 6.1 validator and the server's `/api/trips` checks.
- A trip recorded offline (airplane mode) uploads correctly after connectivity returns.
- Killing the app or reloading mid-trip loses at most 30 s of points.
- Replay of a simulated route produces the same cells and clusters as uploading that file directly.
- Phone-tagged trips are excluded from default pilot and public layers.

---

## 9. Server requirements (`server/`)

Language: TypeScript on Cloudflare Workers, a small router (Hono is acceptable). Tests with Vitest and Miniflare (or Wrangler's local mode).

### 9.1 Endpoints

| Endpoint | Method | Auth | Behaviour |
| --- | --- | --- | --- |
| /api/trips | POST | Device token | Body is raw CSV up to 2 MB. Validate header and row format. Store to R2. Insert `trips` row. Return 200 `{checksum}` (SHA-256 of body). Duplicate checksum: 409 with the same checksum. Too large: 413. Bad token: 401. Bad format: 422 with the first bad line |
| /api/issue | POST | Gate login | Body: device_id, plate, gate, party_size optional. Create `issues` row and a `trip_token`. Return trip_token and feedback URL |
| /api/return | POST | Gate login | Body: device_id. Set `returned_at`. Return whether a trip file has arrived |
| /api/gate/stats | GET | Gate or manager | Issued, returned, 7-day average per day, devices out, supply estimate |
| /api/trips/mine | GET | Operator | Own trips (matched by plate list on the operator account) |
| /api/map/{layer} | GET | Role-based | Layers: heat, slow, interest, counts. Query: from, to, park, gate. Return GeoJSON, only cells with vehicles >= k |
| /api/pins | POST | Operator | Pin on a point within 100 m of own track |
| /api/feedback | POST | Trip token | Rating 1-5, point within 100 m of that trip's track, text up to 280 chars. Stored as pending |
| /api/feedback/moderate | POST | Manager | Approve or reject |
| /api/auth/login, /logout | POST | none | Session cookie, HttpOnly, Secure, SameSite=Lax |

All inputs validated. Rate limit feedback per trip token. Return JSON errors `{error, detail}`.

### 9.2 Authentication
Passwords hashed with a standard memory-hard or PBKDF2 hash available in the Workers runtime (never plain text, never a fast hash). Device tokens are random 32 bytes, stored as hashes, revocable. Roles per Section 1.5.

### 9.3 Scheduling
A scheduled trigger runs processing for unprocessed trips or exports a work queue. If processing exceeds Worker CPU limits, document the alternative: `analysis/run.py` reads trips from R2 and writes cells, clusters and slow segments to D1 (through an admin API or a Wrangler D1 command). Record the choice in `docs/DECISIONS.md`.

---

## 10. Processing requirements (`analysis/`)

Python 3.11+, pandas, numpy, scikit-learn (DBSCAN), shapely or pyproj as needed. Deterministic given the same input and config.

Pipeline per trip, in order:
1. **Parse and validate** the CSV.
2. **Clean:** drop rows with HDOP above 5, and (for `device` trips only) sats under 4; for `phone` trips a blank sats value is accepted (Section 8A.3); drop rows implying speed over 40 m/s or a jump over 200 m in 1 s; drop a trip with fewer than 60 valid points.
3. **Stop detection:** a stop is speed under 0.5 m/s for at least 30 s. Keep stop point and duration.
4. **Bin** valid points into cells; for each (cell, day) count distinct vehicles and sum dwell time.
5. **Slow zones:** divide tracks into segments (use OpenStreetMap track geometry when available, else 100 m chunks of the trip path). A segment is slow if the median speed across at least N vehicles is below 50% of that segment's typical speed. N and thresholds are configuration, defaults N = 5.
6. **Areas of interest:** cluster stop points with DBSCAN (default eps 50 m, min_samples 5); keep clusters with at least 5 distinct vehicles.
7. **Suppress:** public outputs include only cells and clusters with vehicles >= k.
8. **Sensitive points:** a configurable list of sensitive zones is blurred to 500 m or delayed by 7 days in public layers.
9. **Write** results idempotently (re-running the same day gives identical rows).

Provide `analysis/sim/` or `sim/` code to generate synthetic trips along a known loop with planted stops and slow zones, so the pipeline's recall and precision can be tested against known truth.

---

## 11. Web requirements (`web/`)

Vanilla JS modules, one folder per app, shared fetch and map helpers in `shared/`. Mobile-first, readable in sunlight (high contrast), no external fonts. Leaflet map with OpenStreetMap tiles and correct attribution.

| App | Users | Screens |
| --- | --- | --- |
| gate | Gate staff | Login; issue (scan or type device ID, plate); return; counts and supply; unreturned list |
| operator | Operators | Login; my trips list; trip map with stops list, distance, stop time, longest stop; add pin |
| tourist | Tourists | Trip-token page showing their own track; tap a point; star rating and short text; thank-you |
| manager | UWA | Login; map with layer toggles (heat, slow, interest); date range; gate counts; supply chart; feedback moderation |

Rules: each view shows only what its role may see; the tourist page works without login using the trip token; synthetic demo data is clearly labelled "Demo data". Wireframes are in the project proposal, Appendix N.

---

## 12. Privacy and security requirements

- Collect only the fields in Section 6.
- Plates live only in `issues`; never in files, cells, clusters or logs.
- Public and manager aggregate layers obey k-anonymity; individual tracks are visible only to the trip's operator and to named admin staff.
- Raw files are retained for the study period only; provide an admin script `scripts/purge.py` that deletes or de-identifies raw trips older than a configured number of days.
- HTTPS only. Security headers on web responses (CSP, no inline scripts where practical).
- Sanitise all user text before display. Feedback text is moderated before public display.
- No analytics trackers, no third-party scripts other than Leaflet and map tiles.
- Check data location against the Data Protection and Privacy Act before the pilot; record the result in `docs/DECISIONS.md`.

---

## 13. Testing and acceptance

| Area | Test | Acceptance |
| --- | --- | --- |
| Firmware logic | Native unit tests for state machine, geofence, intervals, CSV lines | All pass |
| Firmware hardware (bench) | GNSS fix; SD write; power-pull x20; Wi-Fi upload | Matches proposal tests TC01-TC05, TC08 |
| API | Valid upload; bad token (401); duplicate (409); oversize (413); bad format (422) | Pass |
| API | Cell with fewer than k vehicles is never returned | Pass (TC12) |
| Pipeline | Simulated trips with planted stops and slow zones | Recall of planted points at least 90% within 100 m; no output below k |
| Pipeline | Idempotence | Re-run gives identical rows |
| Web | Role access; tourist cannot see another trip | Pass |
| End to end | Simulated device uploads to local server; gate issue/return; map shows a layer | Pass |
| Performance | 20 simulated devices upload together | At least 98% succeed in 10 min (TC09) |

Field tests (accuracy, battery, hot car, rough road, SUS) are run by humans; the code's job is to make their data easy to export (`scripts/export_eval.py` writes CSV of per-trip fix rate, mean HDOP and sample counts).

---

## 14. Build order (vertical slices)

1. **Repo and tooling.** Layout, linting, CI test run, `STATUS.md`.
2. **Data contract and simulator.** CSV spec, validator, trip simulator with planted ground truth, and the shared test vectors in `sim/vectors/`.
2b. **Phone stand-in app** (Section 8A) as soon as the server accepts uploads (after step 3): record, store offline, upload, replay. From here the whole system can be exercised end to end with phones and no hardware.
3. **Server core.** D1 migrations, `/api/trips`, R2 storage, device tokens, tests.
4. **Analysis pipeline** on simulated data, then connect to the server (Section 9.3 decision).
5. **Gate app and issue/return endpoints.**
6. **Map API and manager app** (heat, slow, interest, counts).
7. **Operator app and pins.**
8. **Tourist page and feedback with moderation.**
9. **Firmware logic library with native tests.**
10. **Firmware on hardware:** GNSS, SD logging, power and battery sense, then Wi-Fi sync with TLS, in that order.
11. **Hardening:** rate limits, purge script, security headers, accessibility pass.
12. **Pilot support:** evaluation export, documentation, handover.

Steps 1-8 need no hardware and can start immediately. Steps 9-10 need the physical prototype.

---

## 15. Deliverables

Working firmware; server and database migrations; analysis pipeline; four web apps; simulator and synthetic data; automated tests; `docs/` with architecture, API reference, deployment guide for Cloudflare, and an operations guide for gate staff; a plain-language privacy note.

---

## 16. Open questions (ask the user, do not guess)

1. ESP32 board: 30 or 38 pin? Confirm WROOM, not WROVER.
2. Which GNSS module will be bought (affects baud rate and config)?
3. Pilot park and gate names (needed for the geofence list)?
4. Is the plate-to-operator account mapping needed in v1, or can operators view trips by trip token only?
5. Where will the data be hosted relative to the Data Protection and Privacy Act (decision needed before the pilot)?
6. Final k value and sensitive-zone list, to be agreed with UWA.
7. Which phones (Android or iPhone, browser) will the team use for simulation? This decides the Wake Lock and background-recording tests in Section 8A.

---

## 17. Traceability to the proposal

FR1-FR9 and NFR1-NFR6 match the BOLT project proposal. FR10, NFR7 and NFR8 are added here for the build. Proposal test cases TC01-TC15 map to Section 13. The proposal's hypotheses H1-H4 are tested by humans in the field; this SRS only requires that the data to evaluate them can be exported.
