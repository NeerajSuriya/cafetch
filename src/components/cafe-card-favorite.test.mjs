import assert from 'node:assert/strict';
import test from 'node:test';

import { shouldShowFavoriteControl } from './cafe-card-favorite.ts';

test('shows the favorite control for live café cards by default', () => {
  assert.equal(shouldShowFavoriteControl(), true);
});
