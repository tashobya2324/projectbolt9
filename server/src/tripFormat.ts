// The trip CSV format from docs/SRS.md Section 6.1, and its validator.
//
// This must agree with analysis/analysis/trip_format.py, the Python
// version of the same rules, through the shared vectors in
// sim/vectors/trip_rows.json rather than by reading each other's source.

export const HEADER = "utc,lat,lon,speed_mps,course,hdop,sats,batt_v";
export const MAX_FILE_BYTES = 2 * 1024 * 1024; // 2 MB, see docs/DECISIONS.md

const FILENAME_RE = /^D\d{3,}_\d{8}T\d{6}Z\.csv$/;
const UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const DECIMAL6_RE = /^-?\d+\.\d{6}$/;
const DECIMAL1_RE = /^-?\d+\.\d$/;
const NUMBER_RE = /^-?\d+(\.\d+)?$/;
const INT_RE = /^\d+$/;

const FIELD_COUNT = 8;

export interface RowError {
  line: number; // 1 based, counting the header as line 1
  text: string;
  reason: string;
}

export interface ValidationResult {
  ok: boolean;
  errors: RowError[];
  rowCount: number;
}

export function firstError(result: ValidationResult): RowError | null {
  return result.errors.length > 0 ? result.errors[0] : null;
}

/** null if the name matches `D<deviceID>_<UTCstart>.csv`; a reason otherwise. */
export function validateFilename(name: string): string | null {
  if (!FILENAME_RE.test(name)) {
    return "file name does not match D<deviceID>_<UTCstart>.csv";
  }
  return null;
}

export interface RowOptions {
  allowBlankPhoneFields?: boolean;
}

/**
 * Returns a reason string if the row is invalid, otherwise null.
 *
 * allowBlankPhoneFields follows Section 8A.3: a phone sourced trip may
 * leave sats and batt_v blank, since the browser Geolocation API has no
 * equivalent reading. A device sourced trip must fill in every field.
 */
export function validateRow(fields: string[], options: RowOptions = {}): string | null {
  const allowBlank = options.allowBlankPhoneFields ?? false;

  if (fields.length !== FIELD_COUNT) {
    return `expected ${FIELD_COUNT} fields, found ${fields.length}`;
  }

  const [utc, lat, lon, speedMps, course, hdop, sats, battV] = fields;

  if (!UTC_RE.test(utc)) {
    return "utc is not an ISO 8601 UTC timestamp, for example 2027-05-04T06:12:01Z";
  }
  if (!DECIMAL6_RE.test(lat)) {
    return "lat must be a decimal degree value with exactly 6 decimals";
  }
  if (!DECIMAL6_RE.test(lon)) {
    return "lon must be a decimal degree value with exactly 6 decimals";
  }
  const latNum = Number(lat);
  const lonNum = Number(lon);
  if (!(latNum >= -90 && latNum <= 90)) {
    return "lat out of range";
  }
  if (!(lonNum >= -180 && lonNum <= 180)) {
    return "lon out of range";
  }
  if (!DECIMAL1_RE.test(speedMps)) {
    return "speed_mps must have exactly 1 decimal";
  }

  if (!(course === "" && allowBlank)) {
    if (!NUMBER_RE.test(course)) {
      return "course must be numeric (blank only allowed for a phone sourced trip)";
    }
  }

  if (!NUMBER_RE.test(hdop)) {
    return "hdop must be numeric";
  }

  if (!(sats === "" && allowBlank)) {
    if (!INT_RE.test(sats)) {
      return "sats must be a non negative integer (blank only allowed for a phone sourced trip)";
    }
  }

  if (!(battV === "" && allowBlank)) {
    if (!NUMBER_RE.test(battV)) {
      return "batt_v must be numeric (blank only allowed for a phone sourced trip)";
    }
  }

  return null;
}

export interface CsvOptions {
  allowBlankPhoneFields?: boolean;
  maxBytes?: number;
}

/**
 * Validates a trip file's contents against Section 6.1. Does not check
 * the file name; call validateFilename for that separately, since a
 * server receiving a POST body may not have a file name at all.
 */
export function validateCsv(text: string, options: CsvOptions = {}): ValidationResult {
  const maxBytes = options.maxBytes ?? MAX_FILE_BYTES;

  if (new TextEncoder().encode(text).length > maxBytes) {
    return { ok: false, errors: [{ line: 0, text: "", reason: "file exceeds 2 MB" }], rowCount: 0 };
  }

  let lines = text.split("\n");
  // A trailing newline produces one empty final element; drop it rather
  // than treat it as a short row.
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines = lines.slice(0, -1);
  }

  if (lines.length === 0) {
    return { ok: false, errors: [{ line: 0, text: "", reason: "file is empty" }], rowCount: 0 };
  }

  if (lines[0] !== HEADER) {
    return {
      ok: false,
      errors: [{ line: 1, text: lines[0], reason: `header must be exactly: ${HEADER}` }],
      rowCount: 0,
    };
  }

  const errors: RowError[] = [];
  let rowCount = 0;

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const lineNumber = i + 1;
    if (line === "") {
      errors.push({ line: lineNumber, text: line, reason: "blank row" });
      continue;
    }
    const fields = line.split(",");
    const reason = validateRow(fields, { allowBlankPhoneFields: options.allowBlankPhoneFields });
    if (reason !== null) {
      errors.push({ line: lineNumber, text: line, reason });
    } else {
      rowCount += 1;
    }
  }

  return { ok: errors.length === 0, errors, rowCount };
}
