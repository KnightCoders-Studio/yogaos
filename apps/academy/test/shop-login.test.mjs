import test from 'node:test';
import assert from 'node:assert/strict';
import { safeApplication } from '../src/lib/journey.ts';

test('sign-in continues to the chosen shop product but never to other addresses', () => {
  assert.equal(safeApplication('/shop?add=3f2b-1'), '/shop?add=3f2b-1');
  assert.equal(safeApplication('/site/abc/apply/course/1'), '/site/abc/apply/course/1');
  for (const bad of ['/shop?add=1&x=//evil.test', '//evil.test/shop?add=1', 'https://evil.test', '/shop', null]) assert.equal(safeApplication(bad), null);
});
