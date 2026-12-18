from datetime import datetime, timezone

from analysis.simulate import fixes_to_csv, simulate_trip
from analysis.trip_format import validate_csv


def test_simulated_trip_passes_the_format_validator():
    fixes, _ = simulate_trip()
    result = validate_csv(fixes_to_csv(fixes))
    assert result.ok, result.first_error
    assert result.row_count == len(fixes)


def test_ground_truth_stop_is_inside_the_trip_window():
    fixes, ground_truth = simulate_trip()
    start = fixes[0].utc
    end = fixes[-1].utc
    stop_start = datetime.fromisoformat(ground_truth["stop"]["start_utc"].replace("Z", "+00:00"))
    stop_end = datetime.fromisoformat(ground_truth["stop"]["end_utc"].replace("Z", "+00:00"))
    assert start <= stop_start < stop_end <= end


def test_planted_stop_fixes_are_at_zero_speed():
    fixes, ground_truth = simulate_trip()
    stop_start = datetime.fromisoformat(ground_truth["stop"]["start_utc"].replace("Z", "+00:00"))
    stop_end = datetime.fromisoformat(ground_truth["stop"]["end_utc"].replace("Z", "+00:00"))
    stopped = [f for f in fixes if stop_start <= f.utc < stop_end]
    assert stopped
    assert all(f.speed_mps == 0.0 for f in stopped)


def test_planted_slow_zone_fixes_are_slower_than_cruise_speed():
    fixes, ground_truth = simulate_trip(cruise_speed_mps=8.0, slow_zone_speed_mps=1.0)
    slow_start = datetime.fromisoformat(ground_truth["slow_zone"]["start_utc"].replace("Z", "+00:00"))
    slow_end = datetime.fromisoformat(ground_truth["slow_zone"]["end_utc"].replace("Z", "+00:00"))
    slow = [f for f in fixes if slow_start <= f.utc < slow_end]
    assert slow
    assert all(f.speed_mps == 1.0 for f in slow)
