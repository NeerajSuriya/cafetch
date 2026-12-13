import type { BoundaryCandidate, BoundaryMatcher } from './neighbourhood-resolver';

export type Coordinate = readonly [longitude: number, latitude: number];

export type NeighbourhoodBoundary = BoundaryCandidate & {
  kind: 'neighbourhood';
  geometry:
    | { type: 'Polygon'; coordinates: readonly (readonly Coordinate[])[] }
    | { type: 'MultiPolygon'; coordinates: readonly (readonly (readonly Coordinate[])[])[] };
};

function pointOnSegment(point: Coordinate, start: Coordinate, end: Coordinate): boolean {
  const [x, y] = point;
  const [startX, startY] = start;
  const [endX, endY] = end;
  const cross = (y - startY) * (endX - startX) - (x - startX) * (endY - startY);
  if (Math.abs(cross) > Number.EPSILON) return false;

  return (
    x >= Math.min(startX, endX) - Number.EPSILON &&
    x <= Math.max(startX, endX) + Number.EPSILON &&
    y >= Math.min(startY, endY) - Number.EPSILON &&
    y <= Math.max(startY, endY) + Number.EPSILON
  );
}

function pointInRing(point: Coordinate, ring: readonly Coordinate[]): boolean {
  if (ring.length < 3) return false;

  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const currentPoint = ring[index];
    const previousPoint = ring[previous];
    if (!currentPoint || !previousPoint) continue;
    if (pointOnSegment(point, previousPoint, currentPoint)) return true;

    const [currentX, currentY] = currentPoint;
    const [previousX, previousY] = previousPoint;
    const intersects =
      currentY > point[1] !== previousY > point[1] &&
      point[0] < ((previousX - currentX) * (point[1] - currentY)) / (previousY - currentY) + currentX;
    if (intersects) inside = !inside;
  }

  return inside;
}

function pointInPolygon(point: Coordinate, polygon: readonly (readonly Coordinate[])[]): boolean {
  const [outerRing, ...holes] = polygon;
  if (!outerRing || !pointInRing(point, outerRing)) return false;
  return !holes.some((hole) => pointInRing(point, hole));
}

function pointInBoundary(point: Coordinate, boundary: NeighbourhoodBoundary): boolean {
  if (boundary.kind !== 'neighbourhood') return false;

  if (boundary.geometry.type === 'Polygon') {
    return pointInPolygon(point, boundary.geometry.coordinates);
  }

  return boundary.geometry.coordinates.some((polygon) => pointInPolygon(point, polygon));
}

export function createBoundaryMatcher(boundaries: readonly NeighbourhoodBoundary[]): BoundaryMatcher {
  for (const boundary of boundaries) {
    if (boundary.kind !== 'neighbourhood') {
      throw new Error(`Unsupported boundary kind: ${boundary.kind}`);
    }
  }

  return {
    match(latitude, longitude) {
      const point: Coordinate = [longitude, latitude];
      return boundaries.filter((boundary) => pointInBoundary(point, boundary));
    },
  };
}
