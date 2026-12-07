import assert from "node:assert/strict";
import { test } from "node:test";
import { formatDateTimeInSaoPaulo, getSaoPauloMonthKey } from "./date-time";

test("formats SQLite UTC timestamps in São Paulo without applying a double offset", () => {
  assert.equal(formatDateTimeInSaoPaulo("2026-12-07 17:33:00"), "07/12/2026 14:33");
});

test("formats ISO timestamps using their explicit offset and São Paulo timezone", () => {
  assert.equal(
    formatDateTimeInSaoPaulo("2026-12-07T14:33:00-03:00"),
    "07/12/2026 14:33",
  );
});

test("calculates the month using São Paulo time at UTC month boundaries", () => {
  assert.equal(getSaoPauloMonthKey("2027-01-01T01:30:00Z"), "2026-12");
});
