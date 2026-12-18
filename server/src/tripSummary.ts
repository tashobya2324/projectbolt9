// A trip's own summary for the operator app (Section 11: "trip map with
// stops list, distance, stop time, longest stop"). Reuses the same
// stop rule as analysis/analysis/pipeline.py's detect_stops, ported
// rather than shared, since this runs in the Worker, not Python.

export interface Fix {
  utc: string;
  lat: number;
  lon: number;
  speedMps: number;
}

export interface Stop {
  startUtc: string;
  endUtc: string;
  durationS: number;
  lat: number;
  lon: number;
}

export interface TripSummary {
  points: Fix[];
  distanceM: number;
  stops: Stop[];
  longestStopS: number;
}

const EARTH_RADIUS_M = 6378137.0;
const STOP_SPEED_MPS = 0.5;
const STOP_MIN_S = 30;

export function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a));
}

export function parseFixes(csvText: string): Fix[] {
  const lines = csvText.trim().split("\n");
  return lines.slice(1).map((line) => {
    const [utc, lat, lon, speedMps] = line.split(",");
    return { utc, lat: Number(lat), lon: Number(lon), speedMps: Number(speedMps) };
  });
}

export function summarizeTrip(fixes: Fix[]): TripSummary {
  let distanceM = 0;
  for (let i = 1; i < fixes.length; i++) {
    distanceM += haversineM(fixes[i - 1].lat, fixes[i - 1].lon, fixes[i].lat, fixes[i].lon);
  }

  const stops: Stop[] = [];
  let run: Fix[] = [];
  const flush = () => {
    if (run.length === 0) return;
    const durationS = (new Date(run[run.length - 1].utc).getTime() - new Date(run[0].utc).getTime()) / 1000;
    if (durationS >= STOP_MIN_S) {
      stops.push({
        startUtc: run[0].utc,
        endUtc: run[run.length - 1].utc,
        durationS,
        lat: run.reduce((s, f) => s + f.lat, 0) / run.length,
        lon: run.reduce((s, f) => s + f.lon, 0) / run.length,
      });
    }
  };
  for (const fix of fixes) {
    if (fix.speedMps < STOP_SPEED_MPS) {
      run.push(fix);
    } else {
      flush();
      run = [];
    }
  }
  flush();

  const longestStopS = stops.reduce((max, s) => Math.max(max, s.durationS), 0);

  return { points: fixes, distanceM, stops, longestStopS };
}

/** Nearest distance in meters from (lat, lon) to any point in the track. */
export function nearestDistanceM(fixes: Fix[], lat: number, lon: number): number {
  let best = Infinity;
  for (const f of fixes) {
    const d = haversineM(f.lat, f.lon, lat, lon);
    if (d < best) best = d;
  }
  return best;
}
