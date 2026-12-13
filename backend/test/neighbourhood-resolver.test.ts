import assert from 'node:assert/strict';
import test from 'node:test';

import { createBoundaryMatcher } from '../src/geography/boundary-matcher';
import { CHENNAI_NEIGHBOURHOODS } from '../src/geography/chennai-neighbourhoods';
import { createNeighbourhoodResolver, normalizeLocality } from '../src/geography/neighbourhood-resolver';

const resolver = createNeighbourhoodResolver({
  city: 'Chennai',
  definitions: CHENNAI_NEIGHBOURHOODS,
  resolverVersion: 'test-v1',
});

test('normalizes punctuation and aliases consistently', () => {
  assert.equal(normalizeLocality('K.K. Nagar'), 'k k nagar');
  assert.equal(normalizeLocality('T. Nagar'), 't nagar');

  const result = resolver.resolve({
    sourceLocality: 'Kodambakkam',
    address: '4/5, Ramasamy Salai, K.K. Nagar, Chennai',
    latitude: null,
    longitude: null,
  });

  assert.deepEqual(result.addressCandidates, ['K.K. Nagar']);
  assert.equal(result.category, 'address_candidate');
  assert.equal(result.canonicalNeighbourhood, 'K.K. Nagar');
});

test('rejects substrings, road-only references, and nearby landmarks', () => {
  const substring = resolver.resolve({
    sourceLocality: 'Perungudi',
    address: '322/2B/141, Kandanchavadi, OMR Road, Perungudi, Chennai',
    latitude: null,
    longitude: null,
  });
  assert.equal(substring.addressCandidates.includes('Avadi'), false);

  const roadOnly = resolver.resolve({
    sourceLocality: 'Royapuram',
    address: '5, Purasaivakkam High Road',
    latitude: null,
    longitude: null,
  });
  assert.deepEqual(roadOnly.addressCandidates, []);
  assert.equal(roadOnly.category, 'unresolved');

  const nearby = resolver.resolve({
    sourceLocality: 'Teynampet',
    address: '95/45, Nungambakkam High Road, Near Nungambakkam, Chennai',
    latitude: null,
    longitude: null,
  });
  assert.deepEqual(nearby.addressCandidates, []);
  assert.equal(nearby.category, 'unresolved');
});

test('marks multiple address localities as ambiguous', () => {
  const result = resolver.resolve({
    sourceLocality: 'Kodambakkam',
    address: 'Sabari Nagar Extension, Mugalivakkam, Porur, Chennai',
    latitude: null,
    longitude: null,
  });

  assert.deepEqual(result.addressCandidates, ['Mugalivakkam', 'Porur']);
  assert.equal(result.category, 'ambiguous');
  assert.equal(result.canonicalNeighbourhood, null);
  assert.equal(result.manualVerificationRequired, true);
});

test('accepts newly verified source localities when the address repeats them explicitly', () => {
  for (const locality of ['Egatoor', 'Oragadam', 'Pallavaram', 'Tambaram']) {
    const result = resolver.resolve({
      sourceLocality: locality,
      address: `1 Main Street, ${locality}, Chennai`,
      latitude: null,
      longitude: null,
    });

    assert.equal(result.category, 'source_agreement');
    assert.equal(result.canonicalNeighbourhood, locality);
  }
});

test('classifies source/address agreement separately', () => {
  const result = resolver.resolve({
    sourceLocality: 'Teynampet',
    address: '67/145, Eldams Road, Teynampet, Chennai',
    latitude: null,
    longitude: null,
  });

  assert.equal(result.category, 'source_agreement');
  assert.equal(result.canonicalNeighbourhood, 'Teynampet');
  assert.equal(result.manualVerificationRequired, false);
});

test('uses a neighbourhood polygon only when explicitly typed as one', () => {
  const matcher = createBoundaryMatcher([
    {
      kind: 'neighbourhood',
      canonicalName: 'Nungambakkam',
      source: 'osm',
      datasetVersion: 'test-boundaries',
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [80.24, 13.06],
          [80.25, 13.06],
          [80.25, 13.07],
          [80.24, 13.07],
          [80.24, 13.06],
        ]],
      },
    },
  ]);
  const boundaryResolver = createNeighbourhoodResolver({
    city: 'Chennai',
    definitions: CHENNAI_NEIGHBOURHOODS,
    boundaryMatcher: matcher,
    resolverVersion: 'test-v1',
  });

  const result = boundaryResolver.resolve({
    sourceLocality: 'Teynampet',
    address: '144, Sterling Road, Nungambakkam, Chennai',
    latitude: 13.065867,
    longitude: 80.242298,
  });

  assert.equal(result.category, 'address_candidate');
  assert.equal(result.confidence, 'high');
  assert.deepEqual(result.evidence, [
    'address_explicit',
    'coordinate_in_boundary',
    'source_locality_differs',
  ]);
  assert.equal(result.boundaryDatasetVersion, 'test-boundaries');
});

test('does not infer a neighbourhood from an administrative boundary type', () => {
  assert.throws(
    () =>
      createBoundaryMatcher([
        {
          kind: 'administrative' as 'neighbourhood',
          canonicalName: 'Chennai',
          source: 'osm',
          datasetVersion: 'test-boundaries',
          geometry: {
            type: 'Polygon',
            coordinates: [[[80.2, 13.0], [80.3, 13.0], [80.3, 13.1], [80.2, 13.0]]],
          },
        },
      ]),
    /Unsupported boundary kind/
  );
});
