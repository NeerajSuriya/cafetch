import assert from 'node:assert/strict';
import test from 'node:test';

import {
  handleDiscoverTabPress,
  registerDiscoverScrollHandler,
  requestDiscoverScrollToTop,
} from './discover-scroll.ts';

test('requests the registered Discover scroll handler', () => {
  let calls = 0;
  const unregister = registerDiscoverScrollHandler(() => {
    calls += 1;
  });

  requestDiscoverScrollToTop();
  requestDiscoverScrollToTop();

  assert.equal(calls, 2);
  unregister();
});

test('unregistering an old handler does not remove a newer handler', () => {
  let calls = 0;
  const unregisterOld = registerDiscoverScrollHandler(() => undefined);
  const unregisterNew = registerDiscoverScrollHandler(() => {
    calls += 1;
  });

  unregisterOld();
  requestDiscoverScrollToTop();

  assert.equal(calls, 1);
  unregisterNew();
});

test('active Discover presses prevent navigation and request a scroll', () => {
  let prevented = 0;
  let calls = 0;
  const unregister = registerDiscoverScrollHandler(() => {
    calls += 1;
  });

  handleDiscoverTabPress('/explore', { preventDefault: () => { prevented += 1; } });

  assert.equal(prevented, 1);
  assert.equal(calls, 1);
  unregister();
});

test('Discover presses from another route keep normal navigation', () => {
  let prevented = 0;
  let calls = 0;
  const unregister = registerDiscoverScrollHandler(() => {
    calls += 1;
  });

  handleDiscoverTabPress('/saved', { preventDefault: () => { prevented += 1; } });

  assert.equal(prevented, 0);
  assert.equal(calls, 0);
  unregister();
});
