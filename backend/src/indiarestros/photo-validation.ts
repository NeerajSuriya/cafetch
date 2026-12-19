import sharp from 'sharp';

import { RequestRateLimiter } from './request-rate-limiter';
import type { IndiaRestrosRestaurantDetail } from './types';

export type PhotoCandidate = NonNullable<IndiaRestrosRestaurantDetail['photos']>[number];

export type PhotoValidationResult = {
  valid: boolean;
  reason?: string;
};

export type PhotoValidator = (photo: PhotoCandidate) => Promise<PhotoValidationResult>;

const imageUrlBase = 'https://indiarestros.com';
const maxPhotoBytes = 20 * 1024 * 1024;
const maxInputPixels = 40_000_000;
const placeholderTerms = ['placeholder', 'no-image', 'no_image', 'noimage', 'image-not-found', 'default-image'];

export function resolvePhotoUrl(value: string): string {
  return new URL(value, imageUrlBase).toString();
}

export function isStructurallyValidPhotoCandidate(photo: PhotoCandidate): boolean {
  if (!photo.url || !photo.src || !photo.src_url || !photo.alt) return false;

  try {
    const imageUrl = new URL(photo.url, imageUrlBase);
    const sourceUrl = new URL(photo.src_url);
    if (!['http:', 'https:'].includes(imageUrl.protocol) || !['http:', 'https:'].includes(sourceUrl.protocol)) {
      return false;
    }
  } catch {
    return false;
  }

  const identity = `${photo.url} ${photo.alt}`.toLowerCase();
  return !placeholderTerms.some((term) => identity.includes(term));
}

export type PhotoValidatorOptions = {
  rateLimiter?: RequestRateLimiter;
  maxRetries?: number;
  retryDelayMs?: number;
};

async function validatePhotoCandidateWithOptions(
  photo: PhotoCandidate,
  options: PhotoValidatorOptions = {},
): Promise<PhotoValidationResult> {
  if (!isStructurallyValidPhotoCandidate(photo)) {
    return { valid: false, reason: 'missing metadata, invalid URL, or placeholder marker' };
  }

  const imageUrl = resolvePhotoUrl(photo.url);
  const maxRetries = options.maxRetries ?? 2;
  const retryDelayMs = options.retryDelayMs ?? 1000;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (options.rateLimiter) await options.rateLimiter.acquire();

    let response: Response;
    try {
      response = await fetch(imageUrl, {
        headers: { Accept: 'image/*' },
        redirect: 'follow',
      });
    } catch (error) {
      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs * 2 ** attempt));
        continue;
      }
      return { valid: false, reason: `image request failed: ${error instanceof Error ? error.message : String(error)}` };
    }

    if (response.status === 429) {
      if (attempt < maxRetries) {
        const retryAfterHeader = response.headers.get('Retry-After');
        const retryAfter = retryAfterHeader ? Number(retryAfterHeader) : Number.NaN;
        const delay = Number.isFinite(retryAfter) ? retryAfter * 1000 : retryDelayMs * 2 ** attempt;
        await new Promise((resolve) => setTimeout(resolve, delay));
        continue;
      }
      return { valid: false, reason: 'image request returned HTTP 429' };
    }

    if (!response.ok) {
      return { valid: false, reason: `image request returned HTTP ${response.status}` };
    }

    const contentType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
    if (!contentType?.startsWith('image/')) {
      return { valid: false, reason: `image response has non-image content type: ${contentType ?? 'missing'}` };
    }

    let bytes: Buffer;
    try {
      bytes = Buffer.from(await response.arrayBuffer());
    } catch (error) {
      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs * 2 ** attempt));
        continue;
      }
      return { valid: false, reason: `image body could not be read: ${error instanceof Error ? error.message : String(error)}` };
    }

    if (bytes.length === 0) return { valid: false, reason: 'image body is empty' };
    if (bytes.length > maxPhotoBytes) return { valid: false, reason: 'image body exceeds 20 MiB' };

    try {
      const metadata = await sharp(bytes, {
        failOn: 'error',
        limitInputPixels: maxInputPixels,
      }).metadata();
      if (!metadata.width || !metadata.height || metadata.width < 1 || metadata.height < 1) {
        return { valid: false, reason: 'image has no usable dimensions' };
      }

      // Decode the complete image while shrinking the output to one pixel; nothing is stored or transformed.
      await sharp(bytes, {
        failOn: 'error',
        limitInputPixels: maxInputPixels,
      }).rotate().resize({ width: 1, height: 1, fit: 'inside' }).toBuffer();
    } catch (error) {
      return { valid: false, reason: `image could not be decoded: ${error instanceof Error ? error.message : String(error)}` };
    }

    return { valid: true };
  }

  return { valid: false, reason: 'image validation exhausted retries' };
}

export const validatePhotoCandidate: PhotoValidator = (photo) => validatePhotoCandidateWithOptions(photo);

export function isRetryablePhotoValidationResult(result: PhotoValidationResult): boolean {
  return Boolean(result.reason && (
    result.reason.includes('HTTP 429') ||
    result.reason.includes('request failed') ||
    result.reason.includes('body could not be read')
  ));
}

export function createPhotoValidator(options: PhotoValidatorOptions = {}): PhotoValidator {
  const cache = new Map<string, Promise<PhotoValidationResult>>();

  return (photo) => {
    let key: string;
    try {
      key = resolvePhotoUrl(photo.url);
    } catch {
      return validatePhotoCandidateWithOptions(photo, options);
    }

    const cached = cache.get(key);
    if (cached) return cached;

    const result = validatePhotoCandidateWithOptions(photo, options);
    cache.set(key, result);
    return result;
  };
}

export async function validatePhotoUrls(
  photos: readonly PhotoCandidate[],
  validator: PhotoValidator = validatePhotoCandidate
): Promise<Set<string>> {
  const validUrls = new Set<string>();
  const concurrency = 8;
  for (let offset = 0; offset < photos.length; offset += concurrency) {
    const batch = photos.slice(offset, offset + concurrency);
    const results = await Promise.all(batch.map(async (photo) => ({
      photo,
      result: await validator(photo),
    })));
    for (const { photo, result } of results) {
      if (result.valid) validUrls.add(photo.url);
    }
  }
  return validUrls;
}
