import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gridTileAt } from '@/lib/slideshow/grid-tile';

const box = { left: 10, top: 20, width: 300, height: 200 };

test('a pointer inside the grid gives its tile, outside the nearest edge tile', () => {
  assert.deepEqual(gridTileAt({ x: 11, y: 21 }, box, 2, 3), { r: 0, c: 0 });
  assert.deepEqual(gridTileAt({ x: 215, y: 125 }, box, 2, 3), { r: 1, c: 2 });
  assert.deepEqual(gridTileAt({ x: -50, y: 900 }, box, 2, 3), { r: 1, c: 0 });
  assert.deepEqual(gridTileAt({ x: 50, y: 50 }, { ...box, width: 0, height: 0 }, 2, 3), { r: 0, c: 0 });
});
