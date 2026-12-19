import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createPhotoValidator,
  validatePhotoCandidate,
} from '../../src/indiarestros/photo-validation';
import { fixtureRestaurantDetail } from './fixtures';

const onePixelPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

function photo() {
  return fixtureRestaurantDetail.photos![0]!;
}

test('accepts a reachable image with an image content type and decodable bytes', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(onePixelPng, {
    status: 200,
    headers: { 'content-type': 'image/png' },
  });

  try {
    const result = await validatePhotoCandidate(photo());
    assert.deepEqual(result, { valid: true });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('retries a temporary image rate-limit response', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    if (calls === 1) return new Response('', { status: 429 });
    return new Response(onePixelPng, {
      status: 200,
      headers: { 'content-type': 'image/png' },
    });
  };

  try {
    const result = await createPhotoValidator({ maxRetries: 1, retryDelayMs: 0 })(photo());
    assert.deepEqual(result, { valid: true });
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('rejects an image URL that returns non-image content', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('not an image', {
    status: 200,
    headers: { 'content-type': 'text/html' },
  });

  try {
    const result = await validatePhotoCandidate(photo());
    assert.equal(result.valid, false);
    assert.match(result.reason ?? '', /non-image content type/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('rejects corrupt image bytes', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('corrupt', {
    status: 200,
    headers: { 'content-type': 'image/webp' },
  });

  try {
    const result = await validatePhotoCandidate(photo());
    assert.equal(result.valid, false);
    assert.match(result.reason ?? '', /could not be decoded/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
