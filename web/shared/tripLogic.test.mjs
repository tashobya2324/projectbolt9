// Runs the shared vectors in sim/vectors/*.json against tripLogic.js,
// the same logic the phone app (web/phone/) uses. Run with:
//   node --test web/shared

import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { geofenceMatch, nextState, shouldLog } from "./tripLogic.js";

function loadVectors(name) {
  const path = fileURLToPath(new URL(`../../sim/vectors/${name}`, import.meta.url));
  return JSON.parse(readFileSync(path, "utf-8"));
}

test("logging rule vectors", () => {
  const { cases } = loadVectors("logging_rule.json");
  for (const c of cases) {
    assert.equal(shouldLog(c.previous, c.candidate), c.should_log, c.name);
  }
});

test("geofence vectors", () => {
  const { geofences, cases } = loadVectors("geofence.json");
  for (const c of cases) {
    assert.equal(geofenceMatch(c.lat, c.lon, geofences), c.expected_gate, c.name);
  }
});

test("state machine vectors", () => {
  const { cases } = loadVectors("state_machine.json");
  for (const c of cases) {
    assert.equal(nextState(c.state, c.input), c.next_state, c.name);
  }
});
