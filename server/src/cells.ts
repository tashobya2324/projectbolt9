// Converts a Section 6.3 cell id ("<x>_<y>" in the same spherical Web
// Mercator grid analysis/analysis/pipeline.py's project_m uses) back to
// real coordinates, so the map API can return GeoJSON rather than raw
// grid indices. Must agree with pipeline.py's projection, not by reading
// its source, but by using the same formula.

const EARTH_RADIUS_M = 6378137.0;

export function cellBoundsLatLon(cellId: string, cellSizeM = 50): [[number, number], [number, number]] {
  const [xStr, yStr] = cellId.split("_");
  const x = Number(xStr);
  const y = Number(yStr);

  const toLatLon = (mx: number, my: number): [number, number] => {
    const lon = (mx / EARTH_RADIUS_M) * (180 / Math.PI);
    const lat = (2 * Math.atan(Math.exp(my / EARTH_RADIUS_M)) - Math.PI / 2) * (180 / Math.PI);
    return [lat, lon];
  };

  const sw = toLatLon(x * cellSizeM, y * cellSizeM);
  const ne = toLatLon((x + 1) * cellSizeM, (y + 1) * cellSizeM);
  return [sw, ne];
}

export function cellPolygon(cellId: string, cellSizeM = 50) {
  const [[swLat, swLon], [neLat, neLon]] = cellBoundsLatLon(cellId, cellSizeM);
  return {
    type: "Polygon" as const,
    coordinates: [
      [
        [swLon, swLat],
        [neLon, swLat],
        [neLon, neLat],
        [swLon, neLat],
        [swLon, swLat],
      ],
    ],
  };
}
