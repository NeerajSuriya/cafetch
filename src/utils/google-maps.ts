export type CafeMapTarget = {
  name: string;
  address: string;
  area?: string | null;
  city?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  googlePlaceId?: string | null;
};

export function getCafeBranchAddress(target: CafeMapTarget): string {
  return [target.address, target.area, target.city].filter(Boolean).join(', ');
}

export function buildGoogleMapsPlaceUrl(target: CafeMapTarget): string {
  const query = encodeURIComponent(`${target.name}, ${getCafeBranchAddress(target)}`);
  const placeId = target.googlePlaceId?.trim();
  const placeQuery = placeId ? `&query_place_id=${encodeURIComponent(placeId)}` : '';

  return `https://www.google.com/maps/search/?api=1&query=${query}${placeQuery}`;
}

export function buildGoogleMapsDirectionsUrl(target: CafeMapTarget): string {
  const destination =
    target.latitude !== null &&
    target.latitude !== undefined &&
    target.longitude !== null &&
    target.longitude !== undefined
      ? `${target.latitude},${target.longitude}`
      : getCafeBranchAddress(target);

  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
}
