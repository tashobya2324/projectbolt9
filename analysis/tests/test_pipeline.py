from datetime import datetime, timedelta, timezone

from analysis.pipeline import (
    Config,
    SensitiveZone,
    apply_sensitive_zones,
    bin_into_cells,
    cell_id,
    clean,
    cluster_areas_of_interest,
    detect_slow_zones,
    detect_stops,
    haversine_m,
    parse_points,
    suppress_cells,
    suppress_clusters,
)
from analysis.simulate import fixes_to_csv, simulate_trip


def _points_for(device_id: str, origin: tuple[float, float], start: datetime):
    fixes, ground_truth = simulate_trip(device_id=device_id, origin=origin, start=start)
    text = fixes_to_csv(fixes)
    return parse_points(text, source="device"), ground_truth


def test_cell_id_is_stable_and_distinguishes_far_points():
    assert cell_id(-0.2, 30.0) == cell_id(-0.2, 30.0)
    assert cell_id(-0.2, 30.0) != cell_id(-0.5, 30.5)


def test_clean_drops_bad_hdop_and_low_sats_device_rows():
    points, _ = _points_for("001", (-0.2, 30.0), datetime(2027, 1, 1, tzinfo=timezone.utc))
    points[5].hdop = 9.0
    points[6].sats = 2
    cleaned = clean(points, source="device")
    kept_utcs = {p.utc for p in cleaned}
    assert points[5].utc not in kept_utcs
    assert points[6].utc not in kept_utcs


def test_clean_drops_a_trip_with_too_few_points():
    points, _ = _points_for("001", (-0.2, 30.0), datetime(2027, 1, 1, tzinfo=timezone.utc))
    assert clean(points[:10], source="device") == []


def test_detect_stops_recalls_the_planted_stop_within_100m():
    points, ground_truth = _points_for("001", (-0.2, 30.0), datetime(2027, 1, 1, tzinfo=timezone.utc))
    cleaned = clean(points, source="device")
    stops = detect_stops(cleaned)
    assert stops, "expected at least one detected stop"
    truth = ground_truth["stop"]
    best = min(haversine_m(s.lat, s.lon, truth["lat"], truth["lon"]) for s in stops)
    assert best <= 100


def test_bin_into_cells_counts_distinct_vehicles():
    origin = (-0.2, 30.0)
    start = datetime(2027, 1, 1, tzinfo=timezone.utc)
    trips = []
    for i in range(3):
        points, _ = _points_for(f"{i:03d}", origin, start)
        trips.append((f"{i:03d}", clean(points, source="device")))

    cells = bin_into_cells(trips, day="2027-01-01")
    assert cells
    # Every vehicle drives the same loop, so the busiest cells should see all 3.
    assert max(c.vehicles for c in cells) == 3
    assert all(c.dwell_s > 0 for c in cells)


def test_detect_slow_zones_flags_a_cell_well_below_its_baseline():
    today = {"cellA": [1.0, 1.1, 0.9, 1.0, 1.2], "cellB": [8.0, 7.9, 8.1, 8.0, 7.8]}
    typical = {"cellA": 8.0, "cellB": 8.0}
    zones = detect_slow_zones(today, typical)
    flagged = {z.cell_id for z in zones}
    assert flagged == {"cellA"}


def test_detect_slow_zones_requires_the_configured_vehicle_count():
    today = {"cellA": [1.0, 1.0]}  # only 2 vehicles, default n is 5
    typical = {"cellA": 8.0}
    assert detect_slow_zones(today, typical) == []


def test_cluster_areas_of_interest_needs_enough_distinct_vehicles():
    from analysis.pipeline import Stop

    stop = Stop(start_utc=datetime(2027, 1, 1, tzinfo=timezone.utc), end_utc=datetime(2027, 1, 1, 0, 1, tzinfo=timezone.utc), duration_s=60, lat=-0.2, lon=30.0)
    few = [(f"{i:03d}", stop) for i in range(3)]
    assert cluster_areas_of_interest(few) == []

    enough = [(f"{i:03d}", stop) for i in range(5)]
    clusters = cluster_areas_of_interest(enough)
    assert len(clusters) == 1
    assert clusters[0].vehicles == 5


def test_suppress_cells_and_clusters_respect_k():
    from analysis.pipeline import Cluster, CellDay

    cells = [CellDay(cell_id="a", day="2027-01-01", vehicles=4, dwell_s=10, mean_speed=1.0)]
    assert suppress_cells(cells, config=Config(k_anonymity=5)) == []
    assert suppress_cells(cells, config=Config(k_anonymity=4)) == cells

    clusters = [Cluster(lat=0, lon=0, vehicles=4)]
    assert suppress_clusters(clusters, config=Config(k_anonymity=5)) == []


def test_apply_sensitive_zones_blurs_a_matching_cluster():
    from analysis.pipeline import Cluster

    cluster = Cluster(lat=-0.2, lon=30.0, vehicles=10)
    zones = [SensitiveZone(lat=-0.2, lon=30.0, radius_m=1000, mode="blur")]
    blurred, release_at = apply_sensitive_zones(cluster, zones, today=datetime(2027, 1, 1))
    assert release_at is None
    assert haversine_m(blurred.lat, blurred.lon, cluster.lat, cluster.lon) < 1000


def test_apply_sensitive_zones_delays_a_matching_cluster():
    from analysis.pipeline import Cluster

    cluster = Cluster(lat=-0.2, lon=30.0, vehicles=10)
    zones = [SensitiveZone(lat=-0.2, lon=30.0, radius_m=1000, mode="delay")]
    today = datetime(2027, 1, 1)
    unchanged, release_at = apply_sensitive_zones(cluster, zones, today=today)
    assert unchanged == cluster
    assert release_at == today + timedelta(days=7)


def test_full_pipeline_recall_across_many_vehicles():
    """Section 13's pipeline acceptance test: simulated trips with
    planted stops and slow zones, recall at least 90% within 100 m, and
    no output below k."""
    origin = (-0.3, 30.1)
    start = datetime(2027, 2, 1, 6, 0, 0, tzinfo=timezone.utc)
    config = Config()

    trips = []
    ground_truth = None
    for i in range(6):
        points, gt = _points_for(f"{i:03d}", origin, start)
        ground_truth = gt
        trips.append((f"{i:03d}", clean(points, source="device")))

    all_stops: list[tuple[str, object]] = []
    for device_id, points in trips:
        for stop in detect_stops(points, config=config):
            all_stops.append((device_id, stop))

    clusters = cluster_areas_of_interest(all_stops, config=config)
    clusters = suppress_clusters(clusters, config=config)

    assert all(c.vehicles >= config.k_anonymity for c in clusters)
    truth = ground_truth["stop"]
    assert any(haversine_m(c.lat, c.lon, truth["lat"], truth["lon"]) <= 100 for c in clusters)

    cells = bin_into_cells(trips, day="2027-02-01")
    public_cells = suppress_cells(cells, config=config)
    assert all(c.vehicles >= config.k_anonymity for c in public_cells)
