import assert from 'node:assert/strict';

import { adaptiveMetrics, sheetWidth, splitColumns, WIDE_MIN, XWIDE_MIN } from '@/lib/ui/adaptive-metrics';

// Phones (and the Duo, Slide Over, narrow Split View) keep the phone layout exactly.
for (const w of [320, 375, 390, 430, 669, WIDE_MIN - 1]) {
  const m = adaptiveMetrics(w);
  assert.equal(m.wide, false, `${w}pt is a phone layout`);
  assert.equal(m.gutter, 16, `${w}pt keeps the 16pt phone margin`);
  assert.equal(sheetWidth(w), null, `${w}pt sheets stay full width`);
}

// iPad portrait: wide, not extra wide.
for (const w of [744, 820, 834, 1024]) {
  const m = adaptiveMetrics(w);
  assert.equal(m.wide, true, `${w}pt is wide`);
  assert.equal(m.xwide, false);
  assert.equal(m.gutter, 32);
  assert.equal(m.inner, w - 64);
}

// iPad landscape.
for (const w of [XWIDE_MIN, 1180, 1366]) {
  const m = adaptiveMetrics(w);
  assert.equal(m.xwide, true, `${w}pt is extra wide`);
  assert.equal(m.gutter, 40);
}

// Sheets float as a centred panel no wider than 640pt, inside the margins.
assert.equal(sheetWidth(820), 640);
assert.equal(sheetWidth(700), 700 - 64);

// Columns: as many minimum-width items as fit, capped.
assert.equal(splitColumns(756, 360, 3, 20), 2, 'iPad portrait: two task cards across');
assert.equal(splitColumns(1100, 360, 3, 20), 2, '11-inch iPad landscape: two across');
assert.equal(splitColumns(1286, 360, 3, 20), 3, '13-inch iPad landscape: three across');
assert.equal(splitColumns(358, 360, 3, 20), 1);
assert.equal(splitColumns(0, 360, 3, 20), 1);
assert.equal(splitColumns(5000, 100, 4, 10), 4, 'capped at max');

// Bad input never breaks a layout.
assert.equal(adaptiveMetrics(Number.NaN).wide, false);
assert.equal(adaptiveMetrics(-5).inner, 0);

console.log('adaptive-metrics.test.ts ok');
