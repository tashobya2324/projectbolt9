"""Runs the shared vectors in sim/vectors/trip_rows.json against the Python
trip format validator. See docs/SRS.md Section 8A.6 for why the vectors
live outside either language's test tree.
"""

import json
from pathlib import Path

import pytest

from analysis.trip_format import HEADER, validate_csv, validate_filename, validate_row

VECTORS_PATH = Path(__file__).resolve().parents[2] / "sim" / "vectors" / "trip_rows.json"


@pytest.fixture(scope="module")
def vectors():
    with open(VECTORS_PATH, encoding="utf-8") as f:
        return json.load(f)


def test_header_matches(vectors):
    assert vectors["header"] == HEADER


def test_valid_filenames(vectors):
    for name in vectors["filenames"]["valid"]:
        assert validate_filename(name) is None, name


def test_invalid_filenames(vectors):
    for name in vectors["filenames"]["invalid"]:
        assert validate_filename(name) is not None, name


def test_valid_device_rows(vectors):
    for fields in vectors["rows"]["valid_device"]:
        assert validate_row(fields, allow_blank_phone_fields=False) is None, fields


def test_valid_phone_rows(vectors):
    for fields in vectors["rows"]["valid_phone"]:
        assert validate_row(fields, allow_blank_phone_fields=True) is None, fields


def test_invalid_rows(vectors):
    for case in vectors["rows"]["invalid"]:
        reason = validate_row(case["fields"], allow_blank_phone_fields=case["allow_blank_phone_fields"])
        assert reason is not None, case["fields"]
        assert case["reason_contains"] in reason, (case["fields"], reason)


def test_validate_csv_accepts_a_whole_valid_file():
    text = (
        "utc,lat,lon,speed_mps,course,hdop,sats,batt_v\n"
        "2027-05-04T06:12:01Z,-0.592100,30.948200,0.0,0.0,1.2,9,4.08\n"
        "2027-05-04T06:12:02Z,-0.592105,30.948210,2.3,88.0,0.9,11,4.07\n"
    )
    result = validate_csv(text)
    assert result.ok
    assert result.row_count == 2
    assert result.errors == []


def test_validate_csv_rejects_a_bad_header():
    text = "utc,lat,lon\n2027-05-04T06:12:01Z,-0.592100,30.948200\n"
    result = validate_csv(text)
    assert not result.ok
    assert result.first_error.line == 1


def test_validate_csv_reports_the_first_bad_line():
    text = (
        "utc,lat,lon,speed_mps,course,hdop,sats,batt_v\n"
        "2027-05-04T06:12:01Z,-0.592100,30.948200,0.0,0.0,1.2,9,4.08\n"
        "2027-05-04T06:12:02Z,-0.5921,30.948210,2.3,88.0,0.9,11,4.07\n"
    )
    result = validate_csv(text)
    assert not result.ok
    assert result.first_error.line == 3
    assert "lat" in result.first_error.reason


def test_validate_csv_rejects_an_oversize_file():
    text = "utc,lat,lon,speed_mps,course,hdop,sats,batt_v\n"
    result = validate_csv(text, max_bytes=10)
    assert not result.ok
    assert "2 MB" in result.first_error.reason
