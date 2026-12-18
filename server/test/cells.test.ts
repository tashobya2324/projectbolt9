import { describe, expect, it } from "vitest";
import { cellBoundsLatLon, cellPolygon } from "../src/cells";

describe("cellBoundsLatLon", () => {
  it("places the cell near the equator and prime meridian for small indices", () => {
    const [[swLat, swLon], [neLat, neLon]] = cellBoundsLatLon("0_0", 50);
    expect(swLat).toBeCloseTo(0, 3);
    expect(swLon).toBeCloseTo(0, 3);
    expect(neLat).toBeGreaterThan(swLat);
    expect(neLon).toBeGreaterThan(swLon);
  });

  it("is consistent with the cell size used", () => {
    const small = cellBoundsLatLon("100_100", 50);
    const large = cellBoundsLatLon("100_100", 100);
    // A 100 m cell is about twice as wide as a 50 m cell at the same index.
    const widthSmall = small[1][1] - small[0][1];
    const widthLarge = large[1][1] - large[0][1];
    expect(widthLarge).toBeGreaterThan(widthSmall * 1.5);
  });
});

describe("cellPolygon", () => {
  it("returns a closed 5 point ring", () => {
    const polygon = cellPolygon("10_10");
    const ring = polygon.coordinates[0];
    expect(ring).toHaveLength(5);
    expect(ring[0]).toEqual(ring[4]);
  });
});
