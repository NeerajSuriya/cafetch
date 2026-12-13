export type LocalityConfidence = 'high' | 'medium' | 'low';

export type ResolutionCategory =
  | 'address_candidate'
  | 'boundary_candidate'
  | 'source_agreement'
  | 'ambiguous'
  | 'unresolved';

export type NeighbourhoodDefinition = {
  canonicalName: string;
  aliases: readonly string[];
};

export type BoundaryCandidate = {
  canonicalName: string;
  source: string;
  datasetVersion: string;
};

export type BoundaryMatcher = {
  match(latitude: number, longitude: number): readonly BoundaryCandidate[];
};

export type NeighbourhoodResolverOptions = {
  city: string;
  definitions: readonly NeighbourhoodDefinition[];
  boundaryMatcher?: BoundaryMatcher;
  resolverVersion: string;
};

export type ResolveNeighbourhoodInput = {
  sourceLocality: string | null | undefined;
  address: string | null | undefined;
  latitude: number | null | undefined;
  longitude: number | null | undefined;
};

export type NeighbourhoodResolution = {
  city: string;
  category: ResolutionCategory;
  canonicalNeighbourhood: string | null;
  addressCandidates: readonly string[];
  boundaryCandidates: readonly string[];
  confidence: LocalityConfidence | null;
  manualVerificationRequired: boolean;
  evidence: readonly string[];
  resolverVersion: string;
  boundaryDatasetVersion: string | null;
};

type NormalizedDefinition = NeighbourhoodDefinition & {
  normalizedCanonicalName: string;
  normalizedAliases: readonly string[];
};

const ROAD_SUFFIX_PATTERN = /^(?:high|main|inner|outer|link|ring)?\s*(?:road|rd|street|st|salai|avenue|ave)\b/;
const NEAR_PATTERN = /(?:^|\s)near$/;

export function normalizeLocality(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[.'’`]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function aliasIsRoadOnly(text: string, start: number, length: number): boolean {
  const before = text.slice(Math.max(0, start - 24), start).trim();
  const after = text.slice(start + length).trim();
  const nextWords = after.split(' ').slice(0, 3).join(' ');

  return ROAD_SUFFIX_PATTERN.test(nextWords) || NEAR_PATTERN.test(before);
}

function findExplicitAliases(text: string, definition: NormalizedDefinition): boolean {
  return definition.normalizedAliases.some((alias) => {
    let start = text.indexOf(alias);
    while (start >= 0) {
      const before = text[start - 1];
      const after = text[start + alias.length];
      const bounded = (before === undefined || before === ' ') && (after === undefined || after === ' ');

      if (bounded && !aliasIsRoadOnly(text, start, alias.length)) return true;
      start = text.indexOf(alias, start + alias.length);
    }

    return false;
  });
}

function normalizeDefinitions(definitions: readonly NeighbourhoodDefinition[]): NormalizedDefinition[] {
  return definitions.map((definition) => ({
    ...definition,
    normalizedCanonicalName: normalizeLocality(definition.canonicalName),
    normalizedAliases: unique([definition.canonicalName, ...definition.aliases].map(normalizeLocality)),
  }));
}

function sourceMatches(sourceLocality: string | null | undefined, definition: NormalizedDefinition): boolean {
  if (!sourceLocality) return false;
  const source = normalizeLocality(sourceLocality);
  return definition.normalizedAliases.includes(source);
}

function getBoundaryMatches(
  boundaryMatcher: BoundaryMatcher | undefined,
  latitude: number | null | undefined,
  longitude: number | null | undefined
): readonly BoundaryCandidate[] {
  if (
    !boundaryMatcher ||
    latitude === null ||
    latitude === undefined ||
    longitude === null ||
    longitude === undefined ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude)
  ) {
    return [];
  }

  return boundaryMatcher.match(latitude, longitude);
}

export function createNeighbourhoodResolver(options: NeighbourhoodResolverOptions) {
  const definitions = normalizeDefinitions(options.definitions);

  return {
    resolve(input: ResolveNeighbourhoodInput): NeighbourhoodResolution {
      const normalizedAddress = normalizeLocality(input.address ?? '');
      const addressMatches = definitions.filter((definition) => findExplicitAliases(normalizedAddress, definition));
      const addressCandidates = unique(addressMatches.map((definition) => definition.canonicalName));
      const boundaryMatches = getBoundaryMatches(options.boundaryMatcher, input.latitude, input.longitude);
      const boundaryCandidates = unique(boundaryMatches.map((match) => match.canonicalName));
      const boundaryDatasetVersions = unique(boundaryMatches.map((match) => match.datasetVersion));
      const sourceDefinition = definitions.find((definition) => sourceMatches(input.sourceLocality, definition));
      const sourceName = input.sourceLocality?.trim() || null;

      if (addressCandidates.length > 1 || boundaryCandidates.length > 1) {
        return {
          city: options.city,
          category: 'ambiguous',
          canonicalNeighbourhood: null,
          addressCandidates,
          boundaryCandidates,
          confidence: 'low',
          manualVerificationRequired: true,
          evidence: ['conflicting_locality_candidates'],
          resolverVersion: options.resolverVersion,
          boundaryDatasetVersion: boundaryDatasetVersions[0] ?? null,
        };
      }

      const addressCandidate = addressCandidates[0] ?? null;
      const boundaryCandidate = boundaryCandidates[0] ?? null;

      if (addressCandidate && boundaryCandidate && addressCandidate !== boundaryCandidate) {
        return {
          city: options.city,
          category: 'ambiguous',
          canonicalNeighbourhood: null,
          addressCandidates,
          boundaryCandidates,
          confidence: 'low',
          manualVerificationRequired: true,
          evidence: ['address_boundary_conflict'],
          resolverVersion: options.resolverVersion,
          boundaryDatasetVersion: boundaryDatasetVersions[0] ?? null,
        };
      }

      if (addressCandidate) {
        const agreesWithSource = sourceDefinition?.canonicalName === addressCandidate;
        const hasBoundarySupport = boundaryCandidate === addressCandidate;

        return {
          city: options.city,
          category: agreesWithSource ? 'source_agreement' : 'address_candidate',
          canonicalNeighbourhood: addressCandidate,
          addressCandidates,
          boundaryCandidates,
          confidence: hasBoundarySupport ? 'high' : 'medium',
          manualVerificationRequired: !agreesWithSource,
          evidence: [
            'address_explicit',
            ...(hasBoundarySupport ? ['coordinate_in_boundary'] : []),
            ...(agreesWithSource ? ['source_locality_agrees'] : ['source_locality_differs']),
          ],
          resolverVersion: options.resolverVersion,
          boundaryDatasetVersion: boundaryDatasetVersions[0] ?? null,
        };
      }

      if (boundaryCandidate) {
        return {
          city: options.city,
          category: 'boundary_candidate',
          canonicalNeighbourhood: boundaryCandidate,
          addressCandidates,
          boundaryCandidates,
          confidence: 'medium',
          manualVerificationRequired: true,
          evidence: ['coordinate_in_boundary', 'address_candidate_missing'],
          resolverVersion: options.resolverVersion,
          boundaryDatasetVersion: boundaryDatasetVersions[0] ?? null,
        };
      }

      return {
        city: options.city,
        category: 'unresolved',
        canonicalNeighbourhood: null,
        addressCandidates,
        boundaryCandidates,
        confidence: null,
        manualVerificationRequired: true,
        evidence: [sourceName ? 'source_locality_only' : 'locality_evidence_missing'],
        resolverVersion: options.resolverVersion,
        boundaryDatasetVersion: null,
      };
    },
  };
}

export type NeighbourhoodResolver = ReturnType<typeof createNeighbourhoodResolver>;
