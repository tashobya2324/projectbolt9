"""The trip CSV format from docs/SRS.md Section 6.1, and its validator.

This is the one place the format's rules live for the analysis pipeline.
The server (server/src, TypeScript) validates the same format on upload;
keep both in step with sim/vectors/trip_rows.json rather than with each
other directly, the same pattern Section 8A.6 uses for the firmware and
phone logging rule.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

HEADER = "utc,lat,lon,speed_mps,course,hdop,sats,batt_v"
MAX_FILE_BYTES = 2 * 1024 * 1024  # 2 MB, Section 6.1. Logged as a decision
# in docs/DECISIONS.md: the SRS does not say MB or MiB, so this picks the
# simplest binary reading rather than a 2,000,000 byte one.

FILENAME_RE = re.compile(r"^D(?P<device_id>\d{3,})_(?P<utc_start>\d{8}T\d{6}Z)\.csv$")
UTC_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")
DECIMAL6_RE = re.compile(r"^-?\d+\.\d{6}$")
DECIMAL1_RE = re.compile(r"^-?\d+\.\d$")
NUMBER_RE = re.compile(r"^-?\d+(\.\d+)?$")
INT_RE = re.compile(r"^\d+$")

FIELD_COUNT = 8


@dataclass
class RowError:
    line: int  # 1 based, counting the header as line 1
    text: str
    reason: str


@dataclass
class ValidationResult:
    ok: bool
    errors: list[RowError] = field(default_factory=list)
    row_count: int = 0

    @property
    def first_error(self) -> RowError | None:
        return self.errors[0] if self.errors else None


def validate_filename(name: str) -> RowError | None:
    """None if the name matches `D<deviceID>_<UTCstart>.csv`; an error otherwise."""
    if not FILENAME_RE.match(name):
        return RowError(line=0, text=name, reason="file name does not match D<deviceID>_<UTCstart>.csv")
    return None


def validate_row(fields: list[str], *, allow_blank_phone_fields: bool = False) -> str | None:
    """Returns a reason string if the row is invalid, otherwise None.

    allow_blank_phone_fields follows Section 8A.3: a phone sourced trip may
    leave sats and batt_v blank, since the browser Geolocation API has no
    equivalent reading. A device sourced trip must fill in every field.
    """
    if len(fields) != FIELD_COUNT:
        return f"expected {FIELD_COUNT} fields, found {len(fields)}"

    utc, lat, lon, speed_mps, course, hdop, sats, batt_v = fields

    if not UTC_RE.match(utc):
        return "utc is not an ISO 8601 UTC timestamp, for example 2027-05-04T06:12:01Z"
    if not DECIMAL6_RE.match(lat):
        return "lat must be a decimal degree value with exactly 6 decimals"
    if not DECIMAL6_RE.match(lon):
        return "lon must be a decimal degree value with exactly 6 decimals"
    if not (-90 <= float(lat) <= 90):
        return "lat out of range"
    if not (-180 <= float(lon) <= 180):
        return "lon out of range"
    if not DECIMAL1_RE.match(speed_mps):
        return "speed_mps must have exactly 1 decimal"

    if not (course == "" and allow_blank_phone_fields):
        if not NUMBER_RE.match(course):
            return "course must be numeric (blank only allowed for a phone sourced trip)"

    if not NUMBER_RE.match(hdop):
        return "hdop must be numeric"

    if not (sats == "" and allow_blank_phone_fields):
        if not INT_RE.match(sats):
            return "sats must be a non negative integer (blank only allowed for a phone sourced trip)"

    if not (batt_v == "" and allow_blank_phone_fields):
        if not NUMBER_RE.match(batt_v):
            return "batt_v must be numeric (blank only allowed for a phone sourced trip)"

    return None


def validate_csv(text: str, *, allow_blank_phone_fields: bool = False, max_bytes: int = MAX_FILE_BYTES) -> ValidationResult:
    """Validates a trip file's contents against Section 6.1. Does not check
    the file name; call validate_filename for that separately, since a
    server receiving a POST body may not have a file name at all.
    """
    if len(text.encode("utf-8")) > max_bytes:
        return ValidationResult(ok=False, errors=[RowError(line=0, text="", reason="file exceeds 2 MB")])

    lines = text.split("\n")
    # A trailing newline produces one empty final element; drop it rather
    # than treat it as a short row.
    if lines and lines[-1] == "":
        lines = lines[:-1]

    if not lines:
        return ValidationResult(ok=False, errors=[RowError(line=0, text="", reason="file is empty")])

    if lines[0] != HEADER:
        return ValidationResult(ok=False, errors=[RowError(line=1, text=lines[0], reason=f"header must be exactly: {HEADER}")])

    errors: list[RowError] = []
    row_count = 0
    for i, line in enumerate(lines[1:], start=2):
        if line == "":
            errors.append(RowError(line=i, text=line, reason="blank row"))
            continue
        fields = line.split(",")
        reason = validate_row(fields, allow_blank_phone_fields=allow_blank_phone_fields)
        if reason is not None:
            errors.append(RowError(line=i, text=line, reason=reason))
        else:
            row_count += 1

    return ValidationResult(ok=len(errors) == 0, errors=errors, row_count=row_count)
