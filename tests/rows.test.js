import test from "node:test";
import assert from "node:assert/strict";
import "../extension/rows.js";
const { match } = globalThis.QuietpostRows;
const record = {
  subject: "Review",
  to: "alex@example.test",
  sent: 210000,
  count: 2,
};
const row = {
  subject: "RE: Review",
  addresses: ["alex@example.test"],
  time: 180000,
  ids: ["thread-f:123456"],
};
test("Known Gmail thread wins after a reply changes the date", () => {
  const messages = [
    { ...record, threads: row.ids },
    { ...record, count: 3, threads: row.ids },
  ];
  const newer = { ...row, time: 86400000 };
  const items = match([newer], messages, false).get(newer);
  assert.equal(
    [...items].reduce((sum, r) => sum + r.count, 0),
    5,
  );
});
test("Never assign a message to a different known thread", () => {
  assert.equal(
    match([row], [{ ...record, threads: ["thread-f:543210"] }], true).size,
    0,
  );
});
test("Ambiguous rows and duplicate sends are skipped", () => {
  assert.equal(
    match([row, { ...row, ids: ["thread-f:654321"] }], [record], true).size,
    0,
  );
  assert.equal(match([row], [record, { ...record }], true).size, 0);
});
test("Matching needs time and recipient evidence outside Sent", () => {
  assert.equal(match([row], [record], false).size, 1);
  for (const other of [
    { addresses: [] },
    { addresses: ["other@example.test"] },
    { time: NaN },
    { time: 86400000 },
  ]) {
    assert.equal(match([{ ...row, ...other }], [record], false).size, 0);
  }
});
test("Allow a small send delay across the minute boundary", () => {
  assert.equal(
    match([{ ...row, time: 240000 }], [{ ...record, sent: 239000 }], true).size,
    1,
  );
  assert.equal(match([{ ...row, time: 240000 }], [record], true).size, 0);
});
test("Confirmed thread IDs disambiguate identical subjects sent in one minute", () => {
  const rows = [row, { ...row, ids: ["thread-f:123457"] }];
  const records = rows.map((r, i) => ({
    ...record,
    sent: record.sent + i * 1000,
    count: i + 1,
  }));
  assert.equal(match(rows, records, true).size, 0);
  const exact = match(
    rows,
    records.map((m, i) => ({ ...m, threads: rows[i].ids })),
    true,
  );
  assert.deepEqual(
    rows.map((r) => [...exact.get(r)][0].count),
    [1, 2],
  );
});
