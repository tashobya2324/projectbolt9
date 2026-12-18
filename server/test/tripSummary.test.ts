import { describe, expect, it } from "vitest";
import { haversineM, nearestDistanceM, parseFixes, summarizeTrip } from "../src/tripSummary";

const CSV =
  "utc,lat,lon,speed_mps,course,hdop,sats,batt_v\n" +
  "2027-01-01T00:00:00Z,0.000000,0.000000,5.0,0.0,1.0,10,4.1\n" +
  "2027-01-01T00:00:01Z,0.000010,0.000000,5.0,0.0,1.0,10,4.1\n" +
  "2027-01-01T00:00:02Z,0.000020,0.000000,0.0,0.0,1.0,10,4.1\n" +
  "2027-01-01T00:00:32Z,0.000020,0.000000,0.0,0.0,1.0,10,4.1\n" +
  "2027-01-01T00:00:33Z,0.000020,0.000000,5.0,0.0,1.0,10,4.1\n";

describe("haversineM", () => {
  it("is zero for the same point", () => {
    expect(haversineM(0, 0, 0, 0)).toBe(0);
  });

  it("is positive for different points", () => {
    expect(haversineM(0, 0, 0, 0.001)).toBeGreaterThan(0);
  });
});

describe("parseFixes and summarizeTrip", () => {
  it("parses every data row", () => {
    expect(parseFixes(CSV)).toHaveLength(5);
  });

  it("finds the planted stop of at least 30 seconds", () => {
    const summary = summarizeTrip(parseFixes(CSV));
    expect(summary.stops).toHaveLength(1);
    expect(summary.stops[0].durationS).toBeGreaterThanOrEqual(30);
    expect(summary.longestStopS).toBe(summary.stops[0].durationS);
  });

  it("sums distance across consecutive points", () => {
    const summary = summarizeTrip(parseFixes(CSV));
    expect(summary.distanceM).toBeGreaterThan(0);
  });
});

describe("nearestDistanceM", () => {
  it("is zero at a point on the track", () => {
    const fixes = parseFixes(CSV);
    expect(nearestDistanceM(fixes, fixes[0].lat, fixes[0].lon)).toBe(0);
  });

  it("is large far from the track", () => {
    const fixes = parseFixes(CSV);
    expect(nearestDistanceM(fixes, 10, 10)).toBeGreaterThan(100);
  });
});
