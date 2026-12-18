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
4. Is the plate to operator account mapping needed in v1, or can operators
   view trips by trip token only.
5. Where the data will be hosted relative to the Data Protection and
   Privacy Act.
6. Final k value and sensitive zone list, to be agreed with UWA.
7. Which phones (Android or iPhone, which browser) the team will use for
   simulation.

## Decisions made so far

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

### December 18, 2026: Blank sats and batt_v allowed only for phone sourced trips

Section 8A.3 (the phone stand in) implies a phone trip may leave sats and
batt_v blank, since the browser Geolocation API has no equivalent reading,
while Section 6.1's core format implies every device sourced row is
complete. The validator takes an explicit allow_blank_phone_fields flag
rather than inferring the trip's source from its content, so the caller
(the phone upload path, later) states its own source instead of the
validator guessing it.
