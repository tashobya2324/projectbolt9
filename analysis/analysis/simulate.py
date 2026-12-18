"""Generates a synthetic trip CSV file (docs/SRS.md Section 6.1) along a
short rectangular loop, with a planted stop and a planted slow zone, plus
a ground truth sidecar file naming where they were placed. Section 13
calls for exactly this: a simulated trip with a known stop and slow zone,
to measure the pipeline's recall against a known answer.

All output from this module is synthetic. Label it as such wherever it is
shown; never present it as a real logged trip (AGENTS.md, SRS Section 0).
"""

from __future__ import annotations

import argparse
import json
import math
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path

METERS_PER_DEGREE_LAT = 111_320.0


@dataclass
class Fix:
    utc: datetime
    lat: float
    lon: float
    speed_mps: float
    course: float


def _offset(lat: float, lon: float, east_m: float, north_m: float) -> tuple[float, float]:
    meters_per_degree_lon = METERS_PER_DEGREE_LAT * math.cos(math.radians(lat))
    return lat + north_m / METERS_PER_DEGREE_LAT, lon + east_m / meters_per_degree_lon


def simulate_trip(
    *,
    device_id: str = "007",
    start: datetime | None = None,
    origin: tuple[float, float] = (-0.200000, 30.000000),
    leg_seconds: int = 120,
    cruise_speed_mps: float = 8.0,
    stop_seconds: int = 60,
    slow_zone_seconds: int = 100,
    slow_zone_speed_mps: float = 1.0,
) -> tuple[list[Fix], dict]:
    """Builds a rectangular loop: east, north, west, south, back to origin.

    A stop (speed 0) is planted partway along the north leg. A slow zone
    is planted partway along the west leg. Returns the fixes and a ground
    truth dict describing where those two features were placed, for a
    later pipeline run to be checked against.
    """
    start = start or datetime(2027, 5, 4, 6, 0, 0, tzinfo=timezone.utc)
    lat0, lon0 = origin
    t = start
    fixes: list[Fix] = []

    def cruise_leg(east_m: float, north_m: float, course: float, seconds: int, speed: float):
        nonlocal t, lat0, lon0
        step_east = east_m / seconds
        step_north = north_m / seconds
        for _ in range(seconds):
            lat0, lon0 = _offset(lat0, lon0, step_east, step_north)
            fixes.append(Fix(t, lat0, lon0, speed, course))
            t += timedelta(seconds=1)

    def stand_still(seconds: int):
        nonlocal t
        for _ in range(seconds):
            fixes.append(Fix(t, lat0, lon0, 0.0, 0.0))
            t += timedelta(seconds=1)

    leg_m = leg_seconds * cruise_speed_mps

    # East leg.
    cruise_leg(leg_m, 0, 90.0, leg_seconds, cruise_speed_mps)

    # North leg, split so the stop lands in the middle of it.
    half = leg_seconds // 2
    cruise_leg(0, leg_m / leg_seconds * half, 0.0, half, cruise_speed_mps)
    stop_start_utc = t
    stop_lat, stop_lon = lat0, lon0
    stand_still(stop_seconds)
    stop_end_utc = t
    cruise_leg(0, leg_m / leg_seconds * (leg_seconds - half), 0.0, leg_seconds - half, cruise_speed_mps)

    # West leg, with a slow zone in the middle of it.
    slow_leg_seconds = leg_seconds + slow_zone_seconds
    slow_leg_m = leg_m  # covers the same distance as the other legs, just slower in the middle
    before = (slow_leg_seconds - slow_zone_seconds) // 2
    after = slow_leg_seconds - slow_zone_seconds - before
    cruise_leg(-slow_leg_m * before / (before + after), 0, 270.0, before, cruise_speed_mps)
    slow_zone_start_utc = t
    slow_zone_start_lat, slow_zone_start_lon = lat0, lon0
    cruise_leg(0, 0, 270.0, slow_zone_seconds, slow_zone_speed_mps)
    slow_zone_end_utc = t
    slow_zone_lat = (slow_zone_start_lat + lat0) / 2
    slow_zone_lon = (slow_zone_start_lon + lon0) / 2
    cruise_leg(-slow_leg_m * after / (before + after), 0, 270.0, after, cruise_speed_mps)

    # South leg, back to the origin.
    cruise_leg(0, -leg_m, 180.0, leg_seconds, cruise_speed_mps)

    ground_truth = {
        "_comment": "Synthetic ground truth for a simulated trip. Not a real device log.",
        "device_id": device_id,
        "stop": {
            "start_utc": stop_start_utc.isoformat().replace("+00:00", "Z"),
            "end_utc": stop_end_utc.isoformat().replace("+00:00", "Z"),
            "lat": stop_lat,
            "lon": stop_lon,
        },
        "slow_zone": {
            "start_utc": slow_zone_start_utc.isoformat().replace("+00:00", "Z"),
            "end_utc": slow_zone_end_utc.isoformat().replace("+00:00", "Z"),
            "lat": slow_zone_lat,
            "lon": slow_zone_lon,
        },
    }
    return fixes, ground_truth


def fixes_to_csv(fixes: list[Fix]) -> str:
    lines = ["utc,lat,lon,speed_mps,course,hdop,sats,batt_v"]
    batt_v = 4.10
    for i, fix in enumerate(fixes):
        batt_v = max(3.60, 4.10 - 0.0001 * i)
        utc = fix.utc.isoformat().replace("+00:00", "Z")
        lines.append(
            f"{utc},{fix.lat:.6f},{fix.lon:.6f},{fix.speed_mps:.1f},{fix.course:.1f},1.1,10,{batt_v:.2f}"
        )
    return "\n".join(lines) + "\n"


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate a synthetic BOLT trip, for testing only.")
    parser.add_argument("--device-id", default="007")
    parser.add_argument("--out", default="sim/output", help="directory to write the CSV and ground truth into")
    args = parser.parse_args()

    fixes, ground_truth = simulate_trip(device_id=args.device_id)
    start_utc = fixes[0].utc.strftime("%Y%m%dT%H%M%SZ")
    filename = f"D{args.device_id}_{start_utc}.csv"

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / filename).write_text(fixes_to_csv(fixes), encoding="utf-8")
    (out_dir / (filename.removesuffix(".csv") + ".ground_truth.json")).write_text(
        json.dumps(ground_truth, indent=2), encoding="utf-8"
    )
    print(f"Wrote {out_dir / filename} ({len(fixes)} fixes, synthetic data)")


if __name__ == "__main__":
    main()
