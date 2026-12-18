// Runs the shared vectors in sim/vectors/trip_rows.json against the
// TypeScript trip format validator. See docs/SRS.md Section 8A.6 for why
// the vectors live outside either language's test tree.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { HEADER, validateCsv, validateFilename, validateRow } from "../src/tripFormat";

const vectorsPath = fileURLToPath(new URL("../../sim/vectors/trip_rows.json", import.meta.url));
const vectors = JSON.parse(readFileSync(vectorsPath, "utf-8"));

describe("trip format vectors", () => {
  it("header matches", () => {
    expect(vectors.header).toBe(HEADER);
  });

  it("accepts valid file names", () => {
    for (const name of vectors.filenames.valid) {
      expect(validateFilename(name), name).toBeNull();
    }
  });

  it("rejects invalid file names", () => {
    for (const name of vectors.filenames.invalid) {
      expect(validateFilename(name), name).not.toBeNull();
    }
  });

  it("accepts valid device rows", () => {
    for (const fields of vectors.rows.valid_device) {
      expect(validateRow(fields, { allowBlankPhoneFields: false }), fields.join(",")).toBeNull();
    }
  });

  it("accepts valid phone rows", () => {
    for (const fields of vectors.rows.valid_phone) {
      expect(validateRow(fields, { allowBlankPhoneFields: true }), fields.join(",")).toBeNull();
    }
  });

  it("rejects invalid rows with the expected reason", () => {
    for (const row of vectors.rows.invalid) {
      const reason = validateRow(row.fields, { allowBlankPhoneFields: row.allow_blank_phone_fields });
      expect(reason, row.fields.join(",")).not.toBeNull();
      expect(reason).toContain(row.reason_contains);
    }
  });
});

describe("validateCsv", () => {
  it("accepts a whole valid file", () => {
    const text =
      "utc,lat,lon,speed_mps,course,hdop,sats,batt_v\n" +
      "2027-05-04T06:12:01Z,-0.592100,30.948200,0.0,0.0,1.2,9,4.08\n" +
      "2027-05-04T06:12:02Z,-0.592105,30.948210,2.3,88.0,0.9,11,4.07\n";
    const result = validateCsv(text);
    expect(result.ok).toBe(true);
    expect(result.rowCount).toBe(2);
    expect(result.errors).toEqual([]);
  });

  it("rejects a bad header", () => {
    const text = "utc,lat,lon\n2027-05-04T06:12:01Z,-0.592100,30.948200\n";
    const result = validateCsv(text);
    expect(result.ok).toBe(false);
    expect(result.errors[0].line).toBe(1);
  });

  it("reports the first bad line", () => {
    const text =
      "utc,lat,lon,speed_mps,course,hdop,sats,batt_v\n" +
      "2027-05-04T06:12:01Z,-0.592100,30.948200,0.0,0.0,1.2,9,4.08\n" +
      "2027-05-04T06:12:02Z,-0.5921,30.948210,2.3,88.0,0.9,11,4.07\n";
    const result = validateCsv(text);
    expect(result.ok).toBe(false);
    expect(result.errors[0].line).toBe(3);
    expect(result.errors[0].reason).toContain("lat");
  });

  it("rejects an oversize file", () => {
    const text = "utc,lat,lon,speed_mps,course,hdop,sats,batt_v\n";
    const result = validateCsv(text, { maxBytes: 10 });
    expect(result.ok).toBe(false);
    expect(result.errors[0].reason).toContain("2 MB");
  });
});
