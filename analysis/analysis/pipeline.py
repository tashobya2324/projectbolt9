"""The processing pipeline from docs/SRS.md Section 10: clean a trip,
detect stops, bin points into cells, detect slow zones across many
vehicles, cluster areas of interest, and suppress anything below k.

Deterministic given the same input and configuration, per Section 10's
own requirement, so every function here is a pure function over plain
data rather than anything that reads a clock or random source itself.
"""

from __future__ import annotations

import math
import statistics
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from sklearn.cluster import DBSCAN

from .trip_format import validate_csv

EARTH_RADIUS_M = 6378137.0


@dataclass(frozen=True)
class Config:
    hdop_max: float = 5.0
    sats_min: int = 4
    speed_max_mps: float = 40.0
    jump_max_m: float = 200.0
    min_valid_points: int = 60
    stop_speed_mps: float = 0.5
    stop_min_s: int = 30
    cell_size_m: float = 50.0
    slow_zone_n: int = 5
    slow_zone_ratio: float = 0.5
    cluster_eps_m: float = 50.0
    cluster_min_samples: int = 5
    cluster_min_vehicles: int = 5
    # The default k below matches the other "at least 5 distinct
    # vehicles" defaults already fixed elsewhere in Section 10; the real
    # value is Section 16 open question 6, still awaiting the team and
    # UWA. See docs/DECISIONS.md.
    k_anonymity: int = 5


DEFAULT_CONFIG = Config()


@dataclass
class Point:
    utc: datetime
    lat: float
    lon: float
    speed_mps: float
    course: float | None
    hdop: float
    sats: int | None
    batt_v: float | None


def parse_points(text: str, *, source: str) -> list[Point]:
    """Parses an already format-valid trip file. Call validate_csv first;
    this raises ValueError if the file is not valid, rather than guessing
    at a row it cannot parse."""
    result = validate_csv(text, allow_blank_phone_fields=(source == "phone"))
    if not result.ok:
        raise ValueError(f"invalid trip file: {result.first_error}")

    points: list[Point] = []
    for line in text.strip("\n").split("\n")[1:]:
        utc, lat, lon, speed_mps, course, hdop, sats, batt_v = line.split(",")
        points.append(
            Point(
                utc=datetime.fromisoformat(utc.replace("Z", "+00:00")),
                lat=float(lat),
                lon=float(lon),
                speed_mps=float(speed_mps),
                course=float(course) if course != "" else None,
                hdop=float(hdop),
                sats=int(sats) if sats != "" else None,
                batt_v=float(batt_v) if batt_v != "" else None,
            )
        )
    return points


def project_m(lat: float, lon: float) -> tuple[float, float]:
    """Spherical Web Mercator, in meters. Acceptable per Section 6.3 as
    long as cell size is applied consistently, which it is here: every
    caller goes through this one function."""
    x = math.radians(lon) * EARTH_RADIUS_M
    y = math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) * EARTH_RADIUS_M
    return x, y


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = EARTH_RADIUS_M
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def cell_id(lat: float, lon: float, *, cell_size_m: float = DEFAULT_CONFIG.cell_size_m) -> str:
    x, y = project_m(lat, lon)
    return f"{math.floor(x / cell_size_m)}_{math.floor(y / cell_size_m)}"


def clean(points: list[Point], *, source: str, config: Config = DEFAULT_CONFIG) -> list[Point]:
    """Section 10 step 2. Returns an empty list if the trip has fewer
    than config.min_valid_points valid points once the drops are applied."""
    kept: list[Point] = []
    previous: Point | None = None
    for p in points:
        if p.hdop > config.hdop_max:
            continue
        if source == "device" and (p.sats is None or p.sats < config.sats_min):
            continue
        if p.speed_mps > config.speed_max_mps:
            continue
        if previous is not None:
            dt = (p.utc - previous.utc).total_seconds()
            if dt > 0:
                jump_m = haversine_m(previous.lat, previous.lon, p.lat, p.lon)
                # "a jump over 200 m in 1 s" reads as an implied speed
                # threshold of 200 m/s, scaled to whatever the actual
                # gap between fixes turns out to be.
                if jump_m / dt > config.jump_max_m:
                    continue
        kept.append(p)
        previous = p

    if len(kept) < config.min_valid_points:
        return []
    return kept


@dataclass
class Stop:
    start_utc: datetime
    end_utc: datetime
    duration_s: float
    lat: float
    lon: float


def detect_stops(points: list[Point], *, config: Config = DEFAULT_CONFIG) -> list[Stop]:
    """Section 10 step 3: a stop is speed under stop_speed_mps for at
    least stop_min_s seconds."""
    stops: list[Stop] = []
    run: list[Point] = []

    def flush():
        if not run:
            return
        duration = (run[-1].utc - run[0].utc).total_seconds()
        if duration >= config.stop_min_s:
            stops.append(
                Stop(
                    start_utc=run[0].utc,
                    end_utc=run[-1].utc,
                    duration_s=duration,
                    lat=statistics.mean(p.lat for p in run),
                    lon=statistics.mean(p.lon for p in run),
                )
            )

    for p in points:
        if p.speed_mps < config.stop_speed_mps:
            run.append(p)
        else:
            flush()
            run = []
    flush()
    return stops


@dataclass
class CellDay:
    cell_id: str
    day: str
    vehicles: int
    dwell_s: float
    mean_speed: float


def bin_into_cells(
    trips: list[tuple[str, list[Point]]], *, day: str, config: Config = DEFAULT_CONFIG
) -> list[CellDay]:
    """Section 10 step 4. trips is a list of (device_id, cleaned points),
    all belonging to the same day."""
    vehicles: dict[str, set[str]] = {}
    dwell: dict[str, float] = {}
    speeds: dict[str, list[float]] = {}

    for device_id, points in trips:
        seen_cells_this_trip: set[str] = set()
        for i, p in enumerate(points):
            cid = cell_id(p.lat, p.lon, cell_size_m=config.cell_size_m)
            seen_cells_this_trip.add(cid)
            dt = 1.0
            if i + 1 < len(points):
                dt = min((points[i + 1].utc - p.utc).total_seconds(), 30.0)
            dwell[cid] = dwell.get(cid, 0.0) + dt
            speeds.setdefault(cid, []).append(p.speed_mps)
        for cid in seen_cells_this_trip:
            vehicles.setdefault(cid, set()).add(device_id)

    return [
        CellDay(
            cell_id=cid,
            day=day,
            vehicles=len(vehicles[cid]),
            dwell_s=dwell[cid],
            mean_speed=statistics.mean(speeds[cid]),
        )
        for cid in vehicles
    ]


@dataclass
class SlowZone:
    cell_id: str
    vehicles: int
    median_speed: float
    typical_speed: float


def detect_slow_zones(
    today_speeds_by_cell: dict[str, list[float]],
    typical_speed_by_cell: dict[str, float],
    *,
    config: Config = DEFAULT_CONFIG,
) -> list[SlowZone]:
    """Section 10 step 5, using the same cell grid as bin_into_cells for
    its segments rather than separate 100 m path chunks (logged in
    docs/DECISIONS.md). today_speeds_by_cell holds one speed per vehicle
    per cell (its median speed while in that cell), so
    cluster_min_samples below counts vehicles, not raw points."""
    zones: list[SlowZone] = []
    for cid, speeds in today_speeds_by_cell.items():
        if len(speeds) < config.slow_zone_n:
            continue
        typical = typical_speed_by_cell.get(cid)
        if typical is None or typical <= 0:
            continue
        median = statistics.median(speeds)
        if median < config.slow_zone_ratio * typical:
            zones.append(SlowZone(cell_id=cid, vehicles=len(speeds), median_speed=median, typical_speed=typical))
    return zones


@dataclass
class Cluster:
    lat: float
    lon: float
    vehicles: int


def cluster_areas_of_interest(
    stops: list[tuple[str, Stop]], *, config: Config = DEFAULT_CONFIG
) -> list[Cluster]:
    """Section 10 step 6. stops is a list of (device_id, Stop)."""
    if not stops:
        return []

    coords = [project_m(stop.lat, stop.lon) for _, stop in stops]
    labels = DBSCAN(eps=config.cluster_eps_m, min_samples=config.cluster_min_samples).fit_predict(coords)

    clusters: list[Cluster] = []
    for label in set(labels):
        if label == -1:
            continue
        members = [(device_id, stop) for (device_id, stop), lbl in zip(stops, labels) if lbl == label]
        distinct_vehicles = {device_id for device_id, _ in members}
        if len(distinct_vehicles) < config.cluster_min_vehicles:
            continue
        clusters.append(
            Cluster(
                lat=statistics.mean(stop.lat for _, stop in members),
                lon=statistics.mean(stop.lon for _, stop in members),
                vehicles=len(distinct_vehicles),
            )
        )
    return clusters


def suppress_cells(cells: list[CellDay], *, config: Config = DEFAULT_CONFIG) -> list[CellDay]:
    """Section 10 step 7: public outputs include only rows at or above k."""
    return [c for c in cells if c.vehicles >= config.k_anonymity]


def suppress_clusters(clusters: list[Cluster], *, config: Config = DEFAULT_CONFIG) -> list[Cluster]:
    return [c for c in clusters if c.vehicles >= config.k_anonymity]


@dataclass(frozen=True)
class SensitiveZone:
    lat: float
    lon: float
    radius_m: float
    mode: str  # 'blur' or 'delay'


def apply_sensitive_zones(
    cluster: Cluster, zones: list[SensitiveZone], *, today: datetime, blur_m: float = 500.0, delay_days: int = 7
) -> tuple[Cluster, datetime | None]:
    """Section 10 step 8 and Section 12. Returns the cluster to publish
    (coordinates rounded to blur_m if a blur zone matched) and, for a
    delay zone, the date the cluster becomes publishable (None if it can
    publish immediately)."""
    for zone in zones:
        if haversine_m(cluster.lat, cluster.lon, zone.lat, zone.lon) <= zone.radius_m:
            if zone.mode == "blur":
                x, y = project_m(cluster.lat, cluster.lon)
                bx = math.floor(x / blur_m) * blur_m + blur_m / 2
                by = math.floor(y / blur_m) * blur_m + blur_m / 2
                blurred_lon = math.degrees(bx / EARTH_RADIUS_M)
                blurred_lat = math.degrees(2 * math.atan(math.exp(by / EARTH_RADIUS_M)) - math.pi / 2)
                return Cluster(lat=blurred_lat, lon=blurred_lon, vehicles=cluster.vehicles), None
            if zone.mode == "delay":
                return cluster, today + timedelta(days=delay_days)
    return cluster, None
