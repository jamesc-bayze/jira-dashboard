import test from 'node:test';
import assert from 'node:assert/strict';
import { menuPosition } from '../shared/menu-position';
test('overlay aligns below the trigger without changing page layout', () => {
  assert.deepEqual(
    menuPosition({ x: 24, y: 70, width: 320, height: 44 }, { width: 1200, height: 800 }, 260),
    { left: 24, top: 118, width: 320, maxHeight: 260 },
  );
});
test('overlay flips above near the bottom and stays within mobile viewport', () => {
  const position = menuPosition(
    { x: 220, y: 550, width: 260, height: 48 },
    { width: 360, height: 640 },
    260,
  );
  assert.deepEqual(position, { left: 88, bottom: 94, width: 260, maxHeight: 260 });
  const compact = menuPosition(
    { x: 0, y: 50, width: 500, height: 44 },
    { width: 320, height: 300 },
    260,
  );
  assert.equal(compact.width, 296);
  assert.equal(compact.left, 12);
  assert.ok(compact.top! + compact.maxHeight <= 288);
});
test('preferred space below is bounded even when more room exists above', () => {
  const position = menuPosition(
    { x: 24, y: 400, width: 260, height: 44 },
    { width: 1200, height: 690 },
    260,
  );
  assert.equal(position.top, 448);
  assert.equal(position.maxHeight, 230);
});
test('wide popover aligns to the end of its actual trigger and clamps on mobile', () => {
  const anchor = { x: 900, y: 90, width: 34, height: 34 };
  const desktop = menuPosition(anchor, { width: 1200, height: 800 }, 520, {
    width: 520,
    align: 'end',
  });
  assert.equal(desktop.left, 414);
  assert.equal(desktop.left + desktop.width, 934);
  assert.equal(desktop.top, 128);
  const mobile = menuPosition(
    { x: 280, y: 90, width: 34, height: 44 },
    { width: 320, height: 600 },
    520,
    { width: 520, align: 'end' },
  );
  assert.equal(mobile.width, 296);
  assert.equal(mobile.left, 12);
  assert.ok(mobile.top! + mobile.maxHeight <= 588);
});

test('content-sized menu uses available height and stays anchored when growing upwards', () => {
  const viewport = { width: 1280, height: 1000 };
  const anchor = { x: 850, y: 100, width: 34, height: 34 };
  const below = menuPosition(anchor, viewport, 'viewport');
  assert.equal(below.maxHeight, 850);
  assert.equal(below.top, 138);
  const above = menuPosition({ ...anchor, y: 650 }, viewport, 'viewport');
  assert.equal(above.bottom, 354);
  assert.equal(above.maxHeight, 634);
});
