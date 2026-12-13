import {
  CHENNAI_NEIGHBOURHOODS,
  CHENNAI_NEIGHBOURHOOD_RESOLVER_VERSION,
} from './chennai-neighbourhoods';
import {
  createNeighbourhoodResolver,
  normalizeLocality,
  type BoundaryMatcher,
  type NeighbourhoodResolution,
  type ResolveNeighbourhoodInput,
} from './neighbourhood-resolver';

const chennaiResolver = createNeighbourhoodResolver({
  city: 'Chennai',
  definitions: CHENNAI_NEIGHBOURHOODS,
  resolverVersion: CHENNAI_NEIGHBOURHOOD_RESOLVER_VERSION,
});

export type { BoundaryMatcher, NeighbourhoodResolution, ResolveNeighbourhoodInput } from './neighbourhood-resolver';
export { createBoundaryMatcher } from './boundary-matcher';
export { createNeighbourhoodResolver, normalizeLocality } from './neighbourhood-resolver';
export { CHENNAI_NEIGHBOURHOODS, CHENNAI_NEIGHBOURHOOD_RESOLVER_VERSION } from './chennai-neighbourhoods';

export function resolverForCity(city: string | null | undefined, boundaryMatcher?: BoundaryMatcher) {
  if (normalizeLocality(city ?? '') !== 'chennai') return null;

  return boundaryMatcher
    ? createNeighbourhoodResolver({
        city: 'Chennai',
        definitions: CHENNAI_NEIGHBOURHOODS,
        boundaryMatcher,
        resolverVersion: CHENNAI_NEIGHBOURHOOD_RESOLVER_VERSION,
      })
    : chennaiResolver;
}

export function resolveChennaiNeighbourhood(
  input: ResolveNeighbourhoodInput & { city?: string | null },
  boundaryMatcher?: BoundaryMatcher
): NeighbourhoodResolution | null {
  const resolver = resolverForCity(input.city, boundaryMatcher);
  if (!resolver) return null;
  return resolver.resolve(input);
}
